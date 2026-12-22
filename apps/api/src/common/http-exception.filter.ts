import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { Response } from "express";
import { Prisma } from "../generated/prisma/client.js";

/** Every error leaves the API as { statusCode, error, message, details? }. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("HTTP");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "Something went wrong on the server";
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === "string") message = body;
      else if (body && typeof body === "object") {
        const b = body as { message?: unknown; details?: unknown };
        message = Array.isArray(b.message) ? String(b.message[0]) : String(b.message ?? exception.message);
        details = b.details;
      }
    } else if (exception instanceof Error && (exception.name === "HunterError" || exception.name === "GooglePlacesError" || exception.name === "AiError" || exception.name === "BlockedUrlError")) {
      // Upstream / safety errors carry user-facing messages.
      const kind = (exception as { kind?: string }).kind;
      const upstream = (exception as { status?: number }).status;
      status =
        exception.name === "BlockedUrlError" || kind === "not_configured" || upstream === 400
          ? HttpStatus.BAD_REQUEST
          : kind === "rate_limit" || upstream === 429
            ? HttpStatus.TOO_MANY_REQUESTS
            : HttpStatus.BAD_GATEWAY;
      message = exception.message;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === "P2025") {
        status = HttpStatus.NOT_FOUND;
        message = "Record not found";
      } else if (exception.code === "P2002") {
        status = HttpStatus.CONFLICT;
        message = "A record with the same unique value already exists";
      } else {
        message = `Database error (${exception.code})`;
      }
    } else if (exception instanceof Prisma.PrismaClientInitializationError || isConnectionError(exception)) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = "Cannot reach the database. Check DATABASE_URL in .env and that the Neon project is running.";
    } else {
      this.logger.error(exception instanceof Error ? exception.stack ?? exception.message : String(exception));
    }

    res.status(status).json({ statusCode: status, error: HttpStatus[status] ?? "Error", message, details });
  }
}

function isConnectionError(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "28P01", "3D000"].includes(code ?? "");
}
