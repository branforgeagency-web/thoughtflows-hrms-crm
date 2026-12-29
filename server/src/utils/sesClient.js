// The one Amazon SES connection, used by utils/mailer.js (sending) and utils/emailBlocks.js (bounce list)
import { SESv2Client } from '@aws-sdk/client-sesv2';

const val = (k) => String(process.env[k] || '').trim();
export const sesRegion = () => val('SES_REGION') || val('AWS_REGION') || val('AWS_DEFAULT_REGION') || 'ap-south-1';
let ses = null; // { region, client }
export function sesClient() {
  const region = sesRegion();
  if (ses?.region !== region) ses = { region, client: new SESv2Client({ region, maxAttempts: 5 }) }; // retries when told to slow down
  return ses.client;
}
