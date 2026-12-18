// Push subscriptions (one row per browser endpoint, scoped by device).

import { z } from "zod";
import { db, newId, pgTs } from "../db";
import { sendPush, type StoredSubscription } from "../push";

export const SubscriptionIn = z.object({
  endpoint: z.string().min(1),
  keys: z.record(z.string(), z.any()),
});
export const UnsubscribeIn = z.object({ endpoint: z.string() });

/** Upsert by endpoint: a browser re-subscribing just moves/refreshes its row. */
export async function saveSubscription(device: string, sub: z.infer<typeof SubscriptionIn>) {
  const json = JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys });
  await db()`
    insert into push_subscriptions (id, device_id, endpoint, subscription_json, created_at)
    values (${newId()}, ${device}, ${sub.endpoint}, ${json}, ${pgTs(new Date())})
    on conflict (endpoint) do update
      set device_id = excluded.device_id, subscription_json = excluded.subscription_json`;
}

export async function removeSubscription(device: string, endpoint: string) {
  await db()`delete from push_subscriptions where endpoint = ${endpoint} and device_id = ${device}`;
}

export async function subscriptionCount(device: string) {
  const [{ n }] = await db()<{ n: number }[]>`
    select count(*)::int as n from push_subscriptions where device_id = ${device}`;
  return n;
}

/**
 * Push `payload` to every subscription of a device. Expired subscriptions
 * (404/410) are deleted. Returns how many deliveries the push service accepted.
 */
export async function sendToDevice(device: string, payload: object) {
  const subs = await db()<{ id: string; subscription_json: string }[]>`
    select id, subscription_json from push_subscriptions where device_id = ${device}`;
  let sent = 0;
  for (const s of subs) {
    let info: StoredSubscription;
    try {
      info = JSON.parse(s.subscription_json);
    } catch {
      await db()`delete from push_subscriptions where id = ${s.id}`;
      continue;
    }
    const { ok, status } = await sendPush(info, payload);
    if (ok) sent++;
    else if (status === 404 || status === 410) {
      await db()`delete from push_subscriptions where id = ${s.id}`;
    }
  }
  return { sent, total: subs.length };
}
