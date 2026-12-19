import { Router } from 'express';
import { verifyFirebaseAuth } from '../middleware/verifyFirebaseAuth.js';
import { db } from '../services/firebaseAdmin.js';

const router = Router();

function isValidPublicKeyJwk(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) return false;
  try {
    const parsed = JSON.parse(value);
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        parsed.kty === 'EC' &&
        parsed.crv === 'P-256' &&
        typeof parsed.x === 'string' &&
        typeof parsed.y === 'string' &&
        !('d' in parsed)
    );
  } catch {
    return false;
  }
}

/**
 * Replaces the authenticated user's registered E2EE public key when they
 * explicitly choose to reset their encryption key and start fresh.
 */
router.post('/reset-key', verifyFirebaseAuth, async (req, res) => {
  const { publicKeyJwk } = req.body ?? {};
  if (!isValidPublicKeyJwk(publicKeyJwk)) {
    return res.status(400).json({ message: 'A valid public EC P-256 JWK is required.' });
  }

  try {
    const userRef = db.collection('users').doc(req.user.uid);
    const snap = await userRef.get();
    if (!snap.exists) {
      return res.status(404).json({ message: 'User profile not found.' });
    }
    await userRef.update({ publicKeyJwk });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: err instanceof Error ? err.message : 'Could not reset encryption key.' });
  }
});

export default router;
