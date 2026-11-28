import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { AffiliateStatus } from '@prisma/client';
import { DiscountType } from '../discounts/discounts.dto';

export class ApplyAffiliateDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  socialHandle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  websiteUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  bio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  preferredCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  payoutMethod?: string;
}

export class CreateAffiliatePartnerAdminDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  referralCode?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(80)
  commissionRatePct?: number;

  @IsOptional()
  @IsEnum(AffiliateStatus)
  status?: AffiliateStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  socialHandle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  payoutMethod?: string;
}

export class UpdateAffiliatePartnerDto {
  @IsOptional()
  @IsEnum(AffiliateStatus)
  status?: AffiliateStatus;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(50)
  commissionRatePct?: number;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  eligibleProductIds?: string[];
}

export class CreateAffiliateCouponDto {
  @IsString()
  partnerId!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(32)
  code!: string;

  @IsEnum(DiscountType)
  type!: DiscountType;

  @IsNumber()
  @IsPositive()
  @Max(100_000)
  value!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minOrderAmount?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  maxUses?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  applicableProductIds?: string[];

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;
}

export class UpdateAffiliateCouponDto {
  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;

  @IsOptional()
  @IsInt()
  @IsPositive()
  maxUses?: number;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}

export class ReviewSelfReferralDto {
  @IsEnum(['APPROVE', 'REVERSE'] as const)
  decision!: 'APPROVE' | 'REVERSE';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

export class CreateAffiliatePayoutDto {
  @IsString()
  partnerId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  reference!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(50)
  method!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
