import { timingSafeEqual } from 'node:crypto';

export function mountCloudJobs(api, db) {
  if (!process.env.VERCEL) return;

  api.get('/internal/reminders', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const supplied = Buffer.from(req.get('authorization') || '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      return res.sendStatus(401);
    }
    res.set('Cache-Control', 'no-store');
    const endpoint = process.env.KV_REST_API_URL?.trim().replace(/^['"]|['"]$/g, '');
    const token = process.env.KV_REST_API_TOKEN?.trim().replace(/^['"]|['"]$/g, '');
    const redisUnavailable = (reason) => res.status(503).json({ error: reason });
    if (!token || !/^[!-~]+$/.test(token)) return redisUnavailable('redis_token_invalid');
    let url;
    try {
      url = new URL(endpoint);
      if (url.protocol !== 'https:' || !url.hostname.endsWith('.upstash.io') || url.username || url.password) {
        return redisUnavailable('redis_endpoint_invalid');
      }
    } catch {
      return redisUnavailable('redis_endpoint_invalid');
    }
    let redis;
    try {
      redis = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['SET', 'propertysphere:reminders:lock', '1', 'NX', 'EX', 300]),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return redisUnavailable('redis_connection_failed');
    }
    const { result, error } = await redis.json().catch(() => ({}));
    if (!redis.ok || error) {
      const detail = typeof error === 'string' ? error : '';
      if (/WRONGPASS|invalid.*token|invalid.*password/i.test(detail)) return redisUnavailable('redis_token_rejected');
      if (/NOPERM|permission|acl/i.test(detail)) return redisUnavailable('redis_acl_denied');
      if (/ip.?allow|ip address|ip.?denied/i.test(detail)) return redisUnavailable('redis_network_denied');
      if (/quota|limit|rate/i.test(detail)) return redisUnavailable('redis_quota_or_limit');
      return redisUnavailable(`redis_http_${redis.status}`);
    }
    if (result === null) return res.json({ processed: 0 });
    if (result !== 'OK') return redisUnavailable('redis_response_invalid');

    const candidates = await db.$queryRaw`
      SELECT i.id
      FROM "Invoice" i
      WHERE NOT i.paid AND i.due BETWEEN CURRENT_DATE AND CURRENT_DATE + 3
        AND NOT EXISTS (
          SELECT 1 FROM "JobReceipt" j WHERE j."jobId" = 'invoice-reminder-' || i.id::text
        )
      ORDER BY i.due, i.id
      LIMIT 25
    `;
    const processed = await db.$transaction(async (tx) => {
      let processed = 0;
      for (const { id } of candidates) {
        const invoice = await tx.invoice.findUnique({ where: { id }, include: { lease: true } });
        if (!invoice || invoice.paid) continue;
        const receipt = await tx.jobReceipt.createMany({
          data: [{ jobId: `invoice-reminder-${id}` }],
          skipDuplicates: true,
        });
        if (!receipt.count) continue;
        await tx.audit.create({
          data: {
            actorId: invoice.lease.tenantId,
            action: 'notification.local-simulated.delivered',
            targetId: id,
          },
        });
        processed++;
      }
      return processed;
    });
    return res.json({ processed });
  });
}
