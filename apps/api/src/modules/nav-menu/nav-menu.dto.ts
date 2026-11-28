import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  registerDecorator,
  ValidateNested,
  ValidateIf,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsValidHref } from './href.validator';

export class CreateNavMenuItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  parentId?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  label!: string;

  @IsString()
  @IsValidHref()
  href!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateNavMenuItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  parentId?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  label?: string;

  @IsOptional()
  @IsString()
  @IsValidHref()
  href?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/**
 * Custom validator: the decorated object must have EXACTLY one of
 * the listed keys. Used to enforce `scope` = `{ top: "top" }` xor
 * `{ parentId: "<id>" }`. Any other key set (empty, both, extra)
 * returns HTTP 400 via the global ValidationPipe.
 *
 * Works together with the global `forbidNonWhitelisted`:
 *   - `forbidNonWhitelisted` rejects unknown keys outright (HTTP 400).
 *   - `@ExactlyOneOf` then guarantees the remaining whitelisted
 *     keys form an exact-one-of set.
 */
export function ExactlyOneOf(
  keys: readonly string[],
  validationOptions?: ValidationOptions,
) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'exactlyOneOf',
      target: object.constructor,
      propertyName,
      constraints: [keys],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const allowed = (args.constraints[0] as readonly string[]) ?? [];
          if (typeof value !== 'object' || value === null) return false;
          const present = Object.keys(value).filter((k) =>
            (value as Record<string, unknown>)[k] !== undefined,
          );
          // Every key must be in the allow-set AND count must be 1.
          if (present.length !== 1) return false;
          if (!allowed.includes(present[0])) return false;
          // The single present key must have a non-empty value.
          const v = (value as Record<string, unknown>)[present[0]];
          if (v === null || v === '') return false;
          return true;
        },
        defaultMessage(args: ValidationArguments): string {
          const allowed = (args.constraints[0] as readonly string[]) ?? [];
          return `scope must contain exactly one of [${allowed.join(
            ', ',
          )}] with a non-empty value`;
        },
      },
    });
  };
}

/**
 * Reorder scope — single concrete class so `@Type(() => …)` produces
 * a real instance whose decorators fire.
 *
 * Branches (mutually exclusive):
 *   * `{ top: "top" }`           — reorder top-level buttons
 *   * `{ parentId: "<cuid>" }`   — reorder sub-items under that parent
 *
 * Validation guarantees (all HTTP 400 via the global ValidationPipe):
 *   * `{}`                              → @ExactlyOneOf rejects
 *   * `{ top, parentId }`               → @ExactlyOneOf rejects
 *   * `{ top: <not "top"> }`            → @IsIn rejects
 *   * `{ parentId: "" }`                → @IsNotEmpty rejects
 *   * `{ parentId: 123 }`               → @IsString rejects
 *   * `{ foo: "bar" }`                  → global forbidNonWhitelisted rejects
 *   * wrong / missing `top` type        → @IsString + @IsIn reject
 *   * missing `parentId` non-empty str  → @IsNotEmpty rejects
 */
export class ReorderScopeDto {
  @ValidateIf((o: ReorderScopeDto) => o.top !== undefined)
  @IsString()
  @IsIn(['top'])
  top?: 'top';

  @ValidateIf((o: ReorderScopeDto) => o.parentId !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  parentId?: string;
}

export class ReorderNavMenuItemDto {
  /**
   * Concrete type with `@Type(() => ReorderScopeDto)` so
   * class-transformer actually constructs an instance whose
   * inner `@ExactlyOneOf`, `@IsString`, `@IsIn`, `@IsNotEmpty`
   * decorators can run. (Previously this used `@Type(() => Object)`
   * which produced a plain object — none of the inner validators
   * fired and the union type was purely cosmetic.)
   */
  @IsDefined()
  @IsObject()
  @ValidateIf((o: ReorderNavMenuItemDto) => o.scope !== undefined)
  @ValidateNested()
  @Type(() => ReorderScopeDto)
  scope!: ReorderScopeDto;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  orderedIds!: string[];
}
