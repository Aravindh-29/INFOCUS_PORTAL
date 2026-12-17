'use client';

import {useEffect,useState} from 'react';
import {reportMicrosoftVerification} from '@/components/portal/secret-reveal-window';
import '@/components/portal/azure-integration.css';

export default function VerificationResult() {
  const [message, setMessage] = useState('Returning to INFOCUS…');
  useEffect(() => {
    const verified = new URLSearchParams(window.location.search).get('status') === 'verified';
    setMessage(verified ? 'Return to the original INFOCUS window to view the secret.' : 'Return to INFOCUS to try verification again.');
    reportMicrosoftVerification(verified ? 'verified' : 'failed');
  }, []);
  return <main className="azure-verification-result">
    <h1>Microsoft verification</h1>
    <p role="status">{message}</p>
    <button type="button" className="secondary" onClick={() => window.close()}>Close window</button>
  </main>;
}
