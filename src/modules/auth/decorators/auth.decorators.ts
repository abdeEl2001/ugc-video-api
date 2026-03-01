import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { JwtPayload } from '../strategies/jwt.strategy';

// ── Mark a route as public (no JWT required) ──────────────────────────────────
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

// ── Extract current user from JWT payload ─────────────────────────────────────
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);

// ── Workspace roles RBAC ─────────────────────────────────────────────────────
export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'viewer';
export const ROLES_KEY = 'roles';
export const Roles = (...roles: WorkspaceRole[]) => SetMetadata(ROLES_KEY, roles);

// ── Credit cost metadata (used by CreditsGuard) ───────────────────────────────
export const CREDIT_COST_KEY = 'creditCost';
export const RequireCredits = (cost: number) => SetMetadata(CREDIT_COST_KEY, cost);
