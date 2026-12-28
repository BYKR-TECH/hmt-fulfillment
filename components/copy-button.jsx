'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyButton({ value, label }) {
  const [result, setResult] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult('Copied');
    } catch {
      setResult('Copy failed');
    }
    window.setTimeout(() => setResult(''), 2000);
  }

  return (
    <span className="copyControl">
      <button type="button" className="iconButton" onClick={copy} title={`Copy ${label}`} aria-label={`Copy ${label}`}>
        {result === 'Copied' ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      </button>
      <small role="status">{result}</small>
    </span>
  );
}
