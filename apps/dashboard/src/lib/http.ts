import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { getSession, type SessionUser } from './auth';

/** Shared API helpers: auth guard, JSON parsing, consistent errors. */

export function json<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function apiError(message: string, code: string, status = 400, details?: unknown): NextResponse {
  return NextResponse.json({ error: message, code, details }, { status, headers: { 'cache-control': 'no-store' } });
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) {
    throw new ApiAuthError('Sign in with Discord to continue');
  }
  return user;
}

export class ApiAuthError extends Error {
  readonly status = 401;
  readonly code = 'UNAUTHORIZED';
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiValidationError('Request body must be valid JSON');
  }
  try {
    return schema.parse(raw);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ApiValidationError(error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    throw error;
  }
}

export class ApiValidationError extends Error {
  readonly status = 422;
  readonly code = 'VALIDATION_ERROR';
}

export class ApiForbiddenError extends Error {
  readonly status = 403;
  readonly code = 'FORBIDDEN';
}

export class ApiNotFoundError extends Error {
  readonly status = 404;
  readonly code = 'NOT_FOUND';
}

/** Route context type: dynamic segments resolve to strings. */
export type RouteContext<T extends Record<string, string> = Record<string, string>> = { params: Promise<T> };

/** Wrap a route handler with consistent error mapping + logging. */
export function handler<T extends Record<string, string> = Record<string, string>>(
  fn: (request: Request, context: RouteContext<T>) => Promise<NextResponse>
) {
  return async (request: Request, context: RouteContext<T>): Promise<NextResponse> => {
    try {
      return await fn(request, context);
    } catch (error) {
      if (error instanceof ApiValidationError) return apiError(error.message, error.code, error.status);
      if (error instanceof ApiAuthError) return apiError(error.message, error.code, error.status);
      if (error instanceof ApiForbiddenError) return apiError(error.message, error.code, error.status);
      if (error instanceof ApiNotFoundError) return apiError(error.message, error.code, error.status);
      const message = (error as Error).message ?? 'unknown error';
      if (message.includes('Forbidden')) return apiError('You do not have access to this resource', 'FORBIDDEN', 403);
      if (message.includes('not found')) return apiError(message, 'NOT_FOUND', 404);
      if (message.includes('limit') || message.includes('full')) return apiError(message, 'CONFLICT', 409);
      console.error('[api] unhandled error', error);
      return apiError('Internal server error', 'INTERNAL', 500);
    }
  };
}

export function paginationFrom(url: URL, defaults = { pageSize: 20 }): { page: number; pageSize: number } {
  const page = Math.max(0, Number(url.searchParams.get('page') ?? 0) || 0);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize') ?? defaults.pageSize) || defaults.pageSize));
  return { page, pageSize };
}
