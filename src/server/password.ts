import { randomBytes,scrypt as scryptCallback,timingSafeEqual } from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
export async function hashPassword(password:string){const salt=randomBytes(16).toString('hex');const key=await scrypt(password,salt,64) as Buffer;return `scrypt:${salt}:${key.toString('hex')}`;}
export async function verifyPassword(password:string,hash:string){const [algorithm,salt,stored]=hash.split(':');if(algorithm!=='scrypt'||!salt||!stored)return false;const key=await scrypt(password,salt,64) as Buffer;const expected=Buffer.from(stored,'hex');return key.length===expected.length&&timingSafeEqual(key,expected);}
