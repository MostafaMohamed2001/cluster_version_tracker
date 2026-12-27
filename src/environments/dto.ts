import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min, ValidateIf } from 'class-validator';
import { ConnectionMode, EnvironmentType } from '@prisma/client';
export class EnvironmentDto {
  @IsString() name!: string;
  @IsEnum(EnvironmentType) type!: EnvironmentType;
  @IsOptional() @IsEnum(ConnectionMode) connectionMode?: ConnectionMode;
  @IsOptional() @IsString() host?: string;
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number;
  @IsOptional() @IsString() username?: string;
  @IsOptional() @IsString() password?: string;
  @IsOptional() @IsString() privateKey?: string;
  @IsOptional() @IsString() passphrase?: string;
  @IsOptional() @IsString() bearerToken?: string;
  @IsOptional() @IsString() clientCertificate?: string;
  @IsOptional() @IsString() clientKey?: string;
  @IsOptional() @IsString() kubeconfigContent?: string;
  @IsOptional() @IsString() apiServer?: string;
  @IsOptional() @IsString() caCertificate?: string;
  @IsOptional() @IsString() hostKeyFingerprint?: string;
  @IsOptional() @IsString() kubeconfigPath?: string;
  @IsOptional() @IsString() kubeContext?: string;
}
export class NamespaceRuleDto {
  @IsIn(['CORE', 'OBSERVABILITY', 'APPLICATIONS']) category!: 'CORE' | 'OBSERVABILITY' | 'APPLICATIONS';
  @IsString() pattern!: string;
  @IsOptional() @IsString() appName?: string;
}
