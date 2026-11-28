import {
  IsString,
  IsInt,
  IsOptional,
  IsArray,
  IsBoolean,
  IsEnum,
  IsUrl,
  IsISO8601,
  MaxLength,
  Min,
  Max,
  IsNotEmpty,
} from 'class-validator';

export class CreateReviewDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsNotEmpty()
  body: string;

  @IsArray()
  @IsOptional()
  images?: string[];
}

export class UpdateReviewDto {
  @IsInt()
  @Min(1)
  @Max(5)
  @IsOptional()
  rating?: number;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  body?: string;

  @IsArray()
  @IsOptional()
  images?: string[];
}

export class CreateSocialReviewDto {
  @IsOptional()
  @IsString()
  productId?: string;

  @IsEnum(['FACEBOOK', 'INSTAGRAM'])
  platform: 'FACEBOOK' | 'INSTAGRAM';

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  authorName: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  authorHandle?: string;

  @IsInt()
  @Min(1)
  @Max(5)
  @IsOptional()
  rating?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;

  @IsUrl({ require_protocol: true })
  @MaxLength(2048)
  sourceUrl: string;

  @IsOptional()
  @IsISO8601()
  sourceDate?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mediaUrls?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderNumber?: string;

  @IsOptional()
  @IsBoolean()
  permissionGranted?: boolean;

  @IsOptional()
  @IsBoolean()
  isApproved?: boolean;
}

export class UpdateSocialReviewDto {
  @IsOptional()
  @IsString()
  productId?: string | null;

  @IsOptional()
  @IsEnum(['FACEBOOK', 'INSTAGRAM'])
  platform?: 'FACEBOOK' | 'INSTAGRAM';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  authorName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  authorHandle?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;

  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(2048)
  sourceUrl?: string;

  @IsOptional()
  @IsISO8601()
  sourceDate?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mediaUrls?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderNumber?: string | null;

  @IsOptional()
  @IsBoolean()
  permissionGranted?: boolean;

  @IsOptional()
  @IsBoolean()
  isApproved?: boolean;
}

export class AdminReviewScreenshotDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  authorName: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  overallFit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  size?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  body: string;

  @IsArray()
  @IsString({ each: true })
  mediaUrls: string[];

  @IsOptional()
  @IsISO8601()
  sourceDate?: string;

  @IsOptional()
  @IsInt()
  helpfulCount?: number;
}
