import { applyDecorators, BadRequestException, PipeTransform } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import type { ZodTypeAny, z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

export function formatZodIssues(issues: z.ZodIssue[]): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || '_';
    (errors[key] ??= []).push(issue.message);
  }
  return errors;
}

/** Validates and transforms a body/query with a Zod schema. Usage: `@Body(new ZodPipe(schema))`. */
export class ZodPipe implements PipeTransform {
  constructor(private readonly schema: ZodTypeAny) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: formatZodIssues(result.error.issues),
      });
    }
    return result.data;
  }
}

function toOpenApi(schema: ZodTypeAny): Record<string, unknown> {
  // Cast through `any`: zod-to-json-schema's generics recurse too deeply for TypeScript here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (zodToJsonSchema as any)(schema, { target: 'openApi3', $refStrategy: 'none' }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
}

/** Documents a Zod body schema in Swagger. */
export const ApiZodBody = (schema: ZodTypeAny) => ApiBody({ schema: toOpenApi(schema) });

/** Documents each field of a Zod object schema as a Swagger query parameter. */
export const ApiZodQuery = (schema: z.AnyZodObject) =>
  applyDecorators(
    ...Object.keys(schema.shape).map((name) => ApiQuery({ name, required: false })),
  );
