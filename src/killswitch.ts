// Emergency stop for runaway cost. The flood alarms and the monthly budget (template.yaml) invoke it through
// SNS. It stops the bot answering (reserved concurrency 0) and disables the distribution that serves
// reserves.json, then emails the alerts topic. Nothing comes back on by itself: see README > Cost limits.
//
// Invoke it directly with {"action":"restore"} to undo, or {"action":"trip"} to test.
import { LambdaClient, PutFunctionConcurrencyCommand } from '@aws-sdk/client-lambda';
import { CloudFrontClient, GetDistributionConfigCommand, UpdateDistributionCommand } from '@aws-sdk/client-cloudfront';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';

interface SnsEvent {
  Records: { Sns: { Subject?: string | null; Message: string } }[];
}
type Event = SnsEvent | { action: 'trip' | 'restore' };

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

const lambda = new LambdaClient({});
const cloudfront = new CloudFrontClient({});
const sns = new SNSClient({});

/** Returns whether anything changed. */
async function setDistributionEnabled(id: string, enabled: boolean) {
  const current = await cloudfront.send(new GetDistributionConfigCommand({ Id: id }));
  const config = current.DistributionConfig;
  if (!config) throw new Error(`No config for distribution ${id}`);
  if (config.Enabled === enabled) return false;
  await cloudfront.send(new UpdateDistributionCommand({ Id: id, IfMatch: current.ETag, DistributionConfig: { ...config, Enabled: enabled } }));
  return true;
}

/** Why it was invoked, for the email: the alarm or budget's own subject line. */
function reason(event: Event) {
  if ('action' in event) return `Invoked by hand (${event.action}).`;
  return event.Records.map(r => r.Sns.Subject || r.Sns.Message.slice(0, 300)).join('\n');
}

export async function handler(event: Event) {
  const functionName = env('BOT_FUNCTION');
  const distributionId = env('DISTRIBUTION_ID');
  const restore = 'action' in event && event.action === 'restore';

  // Each step on its own: one failing must not stop the other.
  const results = await Promise.allSettled([
    lambda.send(new PutFunctionConcurrencyCommand({
      FunctionName: functionName,
      ReservedConcurrentExecutions: restore ? Number(env('NORMAL_CONCURRENCY')) : 0,
    })),
    setDistributionEnabled(distributionId, restore),
  ]);
  const failures = results.flatMap((r, i) => (r.status === 'rejected' ? [`${i === 0 ? 'Lambda' : 'CloudFront'}: ${String(r.reason)}`] : []));
  console.log(JSON.stringify({ restore, reason: reason(event), failures }));

  const body = restore
    ? 'GoatBot is back on. The bot answers again; the distribution takes a few minutes to re-enable.'
    : 'GoatBot is off. The bot no longer answers Discord and reserves.json is no longer served.\n\n' +
      `Why:\n${reason(event)}\n\n` +
      'Turn it back on once the traffic is explained: README > Cost limits.';
  await sns.send(new PublishCommand({
    TopicArn: env('ALERTS_TOPIC'),
    Subject: restore ? 'GoatBot kill switch: restored' : 'GoatBot kill switch: tripped',
    Message: failures.length ? `${body}\n\nSome steps failed. Check them by hand:\n${failures.join('\n')}` : body,
  }));
  if (failures.length) throw new Error(failures.join('; '));
  return { restore, failures };
}
