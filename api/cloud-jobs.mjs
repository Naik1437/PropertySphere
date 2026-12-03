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
    const redis = await fetch(process.env.KV_REST_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['SET', 'propertysphere:reminders:lock', '1', 'NX', 'EX', 300]),
      signal: AbortSignal.timeout(5000),
    });
    if (!redis.ok) return res.sendStatus(503);
    const { result, error } = await redis.json();
    if (error) return res.sendStatus(503);
    if (result !== 'OK') return res.json({ processed: 0 });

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
