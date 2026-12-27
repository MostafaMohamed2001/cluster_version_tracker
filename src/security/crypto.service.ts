import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

@Injectable()
export class CryptoService {
  private key(): Buffer {
    const value = process.env.CREDENTIAL_ENCRYPTION_KEY;
    if (!value || Buffer.from(value, 'base64').length !== 32) throw new InternalServerErrorException('CREDENTIAL_ENCRYPTION_KEY must be a base64 encoded 32-byte key');
    return Buffer.from(value, 'base64');
  }
  encrypt(plain: string): string {
    const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join(':');
  }
  decrypt(payload: string): string {
    const [iv, tag, data] = payload.split(':').map((part) => Buffer.from(part, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', this.key(), iv); decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  }
}
