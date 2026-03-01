import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Inject,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { addDays, addMinutes } from 'date-fns';
import { eq, and, isNull } from 'drizzle-orm';

import { DRIZZLE, DrizzleDB } from '@database/database.module';
import * as schema from '@database/schema';
import { RegisterDto, LoginDto } from './dto/auth.dto';
import { GoogleProfile } from './strategies/google.strategy';
import { JwtPayload } from './strategies/jwt.strategy';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private jwtService: JwtService,
    private config: ConfigService,
  ) {}

  // ─────────────────────────────────────────────────────────────────────────
  // REGISTER
  // ─────────────────────────────────────────────────────────────────────────
  async register(dto: RegisterDto, deviceInfo?: object, ip?: string) {
    // Check for existing user
    const [existing] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, dto.email.toLowerCase()))
      .limit(1);

    if (existing) throw new ConflictException('An account with this email already exists');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const verificationToken = crypto.randomBytes(32).toString('hex');

    // Create user
    const [user] = await this.db
      .insert(schema.users)
      .values({
        email: dto.email.toLowerCase(),
        passwordHash,
        fullName: dto.fullName,
        emailVerificationToken: verificationToken,
      })
      .returning();

    // Auto-create personal workspace
    const workspace = await this.createPersonalWorkspace(user);

    // TODO: Send verification email via email queue
    // await this.emailQueue.add('send-verification', { userId: user.id, token: verificationToken });

    const tokens = await this.generateTokenPair(user, workspace.id, 'owner', deviceInfo, ip);
    return {
      user: this.sanitizeUser(user),
      workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug },
      ...tokens,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // LOGIN
  // ─────────────────────────────────────────────────────────────────────────
  async login(dto: LoginDto, deviceInfo?: object, ip?: string) {
    const [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, dto.email.toLowerCase()))
      .limit(1);

    if (!user) throw new UnauthorizedException('Invalid email or password');
    if (!user.passwordHash) {
      throw new UnauthorizedException('This account uses Google sign-in. Please login with Google.');
    }
    if (!user.isActive) throw new ForbiddenException('Your account has been suspended');

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) throw new UnauthorizedException('Invalid email or password');

    // Update last login
    await this.db
      .update(schema.users)
      .set({ lastLoginAt: new Date() })
      .where(eq(schema.users.id, user.id));

    // Get primary workspace for this user
    const workspace = await this.getPrimaryWorkspace(user.id);

    const tokens = await this.generateTokenPair(
      user,
      workspace.workspaceId,
      workspace.role,
      deviceInfo,
      ip,
    );

    return {
      user: this.sanitizeUser(user),
      workspace: { id: workspace.workspaceId, role: workspace.role },
      ...tokens,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // GOOGLE OAUTH
  // ─────────────────────────────────────────────────────────────────────────
  async googleLogin(profile: GoogleProfile, deviceInfo?: object, ip?: string) {
    // Look up by Google ID first, then by email
    let [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.googleId, profile.googleId))
      .limit(1);

    if (!user) {
      // Check if email exists (link accounts)
      const [byEmail] = await this.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.email, profile.email.toLowerCase()))
        .limit(1);

      if (byEmail) {
        // Link Google ID to existing account
        [user] = await this.db
          .update(schema.users)
          .set({ googleId: profile.googleId, avatarUrl: profile.avatarUrl, isEmailVerified: true })
          .where(eq(schema.users.id, byEmail.id))
          .returning();
      } else {
        // Create new user via Google
        [user] = await this.db
          .insert(schema.users)
          .values({
            email: profile.email.toLowerCase(),
            googleId: profile.googleId,
            fullName: profile.fullName,
            avatarUrl: profile.avatarUrl,
            isEmailVerified: true,
          })
          .returning();

        await this.createPersonalWorkspace(user);
      }
    }

    if (!user.isActive) throw new ForbiddenException('Account suspended');

    await this.db
      .update(schema.users)
      .set({ lastLoginAt: new Date() })
      .where(eq(schema.users.id, user.id));

    const workspace = await this.getPrimaryWorkspace(user.id);
    return this.generateTokenPair(user, workspace.workspaceId, workspace.role, deviceInfo, ip);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // REFRESH TOKENS (rotation)
  // ─────────────────────────────────────────────────────────────────────────
  async refresh(rawRefreshToken: string, deviceInfo?: object, ip?: string) {
    const tokenHash = this.hashToken(rawRefreshToken);

    const [stored] = await this.db
      .select()
      .from(schema.refreshTokens)
      .where(
        and(
          eq(schema.refreshTokens.tokenHash, tokenHash),
          isNull(schema.refreshTokens.revokedAt),
        ),
      )
      .limit(1);

    if (!stored) throw new UnauthorizedException('Refresh token is invalid');
    if (stored.expiresAt < new Date()) {
      // Invalidate expired token
      await this.db
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(schema.refreshTokens.id, stored.id));
      throw new UnauthorizedException('Refresh token has expired. Please login again.');
    }

    // Fetch user
    const [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, stored.userId))
      .limit(1);

    if (!user || !user.isActive) throw new UnauthorizedException('User not found or suspended');

    // ROTATE: revoke old token immediately
    await this.db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.refreshTokens.id, stored.id));

    const workspace = await this.getPrimaryWorkspace(user.id);
    return this.generateTokenPair(user, workspace.workspaceId, workspace.role, deviceInfo, ip);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // LOGOUT
  // ─────────────────────────────────────────────────────────────────────────
  async logout(rawRefreshToken: string) {
    if (!rawRefreshToken) return;
    const tokenHash = this.hashToken(rawRefreshToken);
    await this.db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(schema.refreshTokens.tokenHash, tokenHash));
  }

  async logoutAll(userId: string) {
    await this.db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)),
      );
  }

  // ─────────────────────────────────────────────────────────────────────────
  // FORGOT / RESET PASSWORD
  // ─────────────────────────────────────────────────────────────────────────
  async forgotPassword(email: string) {
    const [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, email.toLowerCase()))
      .limit(1);

    // Always return success to prevent email enumeration
    if (!user) return { message: 'If the email exists, a reset link has been sent.' };

    const resetToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = addMinutes(new Date(), 30);

    await this.db
      .update(schema.users)
      .set({ passwordResetToken: resetToken, passwordResetExpiresAt: expiresAt })
      .where(eq(schema.users.id, user.id));

    // TODO: Send reset email via email queue
    return { message: 'If the email exists, a reset link has been sent.' };
  }

  async resetPassword(token: string, newPassword: string) {
    const [user] = await this.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.passwordResetToken, token))
      .limit(1);

    if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
      throw new UnauthorizedException('Password reset token is invalid or has expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await this.db
      .update(schema.users)
      .set({ passwordHash, passwordResetToken: null, passwordResetExpiresAt: null })
      .where(eq(schema.users.id, user.id));

    // Invalidate all refresh tokens for security
    await this.logoutAll(user.id);

    return { message: 'Password reset successfully. Please login with your new password.' };
  }

  // ─────────────────────────────────────────────────────────────────────────
  // PRIVATE HELPERS
  // ─────────────────────────────────────────────────────────────────────────

  private async generateTokenPair(
    user: schema.User,
    workspaceId: string,
    role: string,
    deviceInfo?: object,
    ip?: string,
  ): Promise<AuthTokens> {
    const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
      sub: user.id,
      wsId: workspaceId,
      role,
      plan: 'free', // TODO: load from workspace
    };

    const [accessToken, rawRefreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.config.get<string>('jwt.accessSecret'),
        expiresIn: this.config.get<string>('jwt.accessExpiry', '15m'),
      }),
      Promise.resolve(crypto.randomBytes(64).toString('hex')),
    ]);

    const tokenHash = this.hashToken(rawRefreshToken);
    const refreshExpiry = this.config.get<string>('jwt.refreshExpiry', '30d');
    const expiresAt = addDays(new Date(), 30);

    await this.db.insert(schema.refreshTokens).values({
      userId: user.id,
      tokenHash,
      deviceInfo: deviceInfo ?? {},
      ipAddress: ip as any,
      expiresAt,
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: 900, // 15 min in seconds
    };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async getPrimaryWorkspace(userId: string) {
    const [member] = await this.db
      .select()
      .from(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, userId))
      .orderBy(schema.workspaceMembers.createdAt)
      .limit(1);

    if (!member) throw new NotFoundException('No workspace found for this user');
    return member;
  }

  private async createPersonalWorkspace(user: schema.User) {
    const slug = await this.generateUniqueSlug(user.fullName || user.email);

    const [workspace] = await this.db
      .insert(schema.workspaces)
      .values({
        name: `${user.fullName || user.email.split('@')[0]}'s Workspace`,
        slug,
        ownerId: user.id,
        plan: 'free',
        creditBalance: 10, // free tier starting credits
      })
      .returning();

    await this.db.insert(schema.workspaceMembers).values({
      workspaceId: workspace.id,
      userId: user.id,
      role: 'owner',
      acceptedAt: new Date(),
    });

    return workspace;
  }

  private async generateUniqueSlug(name: string): Promise<string> {
    const { default: slugify } = await import('slugify');
    const base = slugify(name, { lower: true, strict: true }).slice(0, 50);
    const suffix = crypto.randomBytes(4).toString('hex');
    return `${base}-${suffix}`;
  }

  sanitizeUser(user: schema.User) {
    const { passwordHash, emailVerificationToken, passwordResetToken, passwordResetExpiresAt, ...safe } = user;
    return safe;
  }
}
