import {z} from 'zod';

export const MAX_CLIENT_CONTACTS=10;

// Store one canonical address per employee, regardless of case or surrounding spaces.
export const clientEmailsSchema=z.array(
 z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid client email address.'))
).max(MAX_CLIENT_CONTACTS,`Add up to ${MAX_CLIENT_CONTACTS} client email addresses.`)
 .transform(emails=>[...new Set(emails)]);
