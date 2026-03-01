import {
  Injectable,
  CanActivate,
  ExecutionContext,
  PaymentRequiredException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CREDIT_COST_KEY } from '../auth/decorators/auth.decorators';
import { CreditsService } from './credits.service';

@Injectable()
export class CreditsGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private creditsService: CreditsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const cost = this.reflector.getAllAndOverride<number>(CREDIT_COST_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (cost === undefined || cost === null) return true;

    const request = context.switchToHttp().getRequest();
    const { wsId } = request.user;

    if (!wsId) return false;

    // Will throw PaymentRequiredException if insufficient
    await this.creditsService.guard(wsId, cost);

    // Attach to request for downstream use
    request.creditCost = cost;
    return true;
  }
}
