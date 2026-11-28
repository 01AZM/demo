import { BadRequestException } from '@nestjs/common';
import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

/**
 * Strict relative-path validator for `NavMenuItem.href`.
 *
 * Allow-set:
 *   - Must start with "/".
 *   - Must NOT start with "//" (protocol-relative).
 *   - May include "?query" and "#fragment".
 *   - Reject: empty, whitespace, newlines, backslashes, "..", and
 *     dangerous schemes (http://, https://, mailto:, tel:,
 *     javascript:, data:) — even when prefixed with a slash.
 *
 * Exposed as a class-validator decorator (`@IsValidHref`) so the
 * global ValidationPipe returns a proper 400 on violation.
 */
export function assertValidHref(href: unknown): asserts href is string {
  if (typeof href !== 'string') {
    throw new BadRequestException('href must be a string');
  }
  if (href.length === 0) {
    throw new BadRequestException('href must not be empty');
  }
  if (href !== href.trim()) {
    throw new BadRequestException(
      'href must not contain leading or trailing whitespace',
    );
  }
  if (/[\s\n\r\t]/.test(href)) {
    throw new BadRequestException('href must not contain whitespace');
  }
  if (href.includes('\\')) {
    throw new BadRequestException('href must not contain backslashes');
  }
  if (href.includes('..')) {
    throw new BadRequestException(
      'href must not contain a path traversal sequence',
    );
  }
  if (!href.startsWith('/')) {
    throw new BadRequestException('href must start with "/"');
  }
  if (href.startsWith('//')) {
    throw new BadRequestException('href must not be protocol-relative');
  }
  const lower = href.toLowerCase();
  if (
    lower.startsWith('/http:') ||
    lower.startsWith('/https:') ||
    lower.startsWith('/mailto:') ||
    lower.startsWith('/tel:') ||
    lower.startsWith('/javascript:') ||
    lower.startsWith('/data:')
  ) {
    throw new BadRequestException('href must be an internal relative path');
  }
}

export function IsValidHref(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidHref',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          try {
            assertValidHref(value);
            return true;
          } catch {
            return false;
          }
        },
        defaultMessage(args: ValidationArguments): string {
          try {
            assertValidHref(args.value);
            return 'href is valid';
          } catch (e) {
            return e instanceof BadRequestException
              ? e.message
              : 'href is invalid';
          }
        },
      },
    });
  };
}
