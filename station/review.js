// Human-in-the-loop queue + drift stats for the supervisor screen.
import { getCheck, updateCheck, listChecks, dbMode } from '../lib/db.js';
import { body, send, background } from '../lib/http.js';
import { publish, checkEvent, TOPICS } from '../lib/events.js';

const DRIFT_THRESHOLD = 0.2;

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      if (req.query?.id) {
        const c = await getCheck(req.query.id);
        return c ? send(res, 200, { id: c.id, review_status: c.review_status, provisional_verdict: c.provisional_verdict, scanned_code: c.scanned_code })
                 : send(res, 404, { error: 'not found' });
      }
      const pending = await listChecks({ pendingOnly: true, limit: 20 });
      const recent = await listChecks({ limit: 50 });
      const aiReads = recent.filter(c => (c.source || '').startsWith('AI') || (c.source || '').includes('OCR'));
      const reviewed = recent.filter(c => c.review_status === 'approved' || c.review_status === 'rejected');
      const rejected = reviewed.filter(c => c.review_status === 'rejected').length;
      const rejectRate = reviewed.length ? rejected / reviewed.length : 0;
      return send(res, 200, {
        dbMode, pending, recent: recent.slice(0, 15),
        drift: { aiReads: aiReads.length, reviewed: reviewed.length, rejected, rejectRate, threshold: DRIFT_THRESHOLD, alert: reviewed.length >= 3 && rejectRate > DRIFT_THRESHOLD },
      });
    }
    if (req.method === 'POST') {
      const b = await body(req);
      if (!['approve', 'reject'].includes(b.decision)) return send(res, 400, { error: 'decision must be approve or reject' });
      const c = await getCheck(b.id);
      if (!c || c.review_status !== 'pending') return send(res, 409, { error: 'not pending' });
      const updated = await updateCheck(b.id, {
        review_status: b.decision === 'approve' ? 'approved' : 'rejected',
        verdict: b.decision === 'approve' ? c.provisional_verdict : 'rejected_read',
        reviewed_by: String(b.reviewer || 'supervisor').slice(0, 40), reviewed_at: new Date().toISOString(),
      });
      background(publish(TOPICS.reviews, checkEvent(updated, { type: 'review' })));
      return send(res, 200, updated);
    }
    send(res, 405, { error: 'GET or POST' });
  } catch (e) { console.error(e); send(res, 500, { error: 'review failed' }); }
}
