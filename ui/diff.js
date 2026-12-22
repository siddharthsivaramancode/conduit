// Line diff (LCS) for showing edits as a unified diff with line numbers.
(function () {
  function lines(s) { const a = String(s ?? '').replace(/\r\n/g, '\n').split('\n'); if (a.length > 1 && a[a.length - 1] === '') a.pop(); return a; }

  function diff(oldText, newText) {
    const a = lines(oldText), b = lines(newText);
    // Trim the shared start and end so big files stay fast.
    let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
    const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
    const out = [];
    for (let i = 0; i < pre; i++) out.push({ t: ' ', s: a[i], o: i + 1, n: i + 1 });
    if (A.length * B.length > 4_000_000) {
      A.forEach((s, i) => out.push({ t: '-', s, o: pre + i + 1 }));
      B.forEach((s, i) => out.push({ t: '+', s, n: pre + i + 1 }));
    } else {
      const m = A.length, n = B.length;
      const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
      for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      let i = 0, j = 0;
      while (i < m || j < n) {
        if (i < m && j < n && A[i] === B[j]) { out.push({ t: ' ', s: A[i], o: pre + i + 1, n: pre + j + 1 }); i++; j++; }
        else if (i < m && (j >= n || dp[i + 1][j] >= dp[i][j + 1])) { out.push({ t: '-', s: A[i], o: pre + i + 1 }); i++; }
        else { out.push({ t: '+', s: B[j], n: pre + j + 1 }); j++; }
      }
    }
    for (let k = 0; k < suf; k++) out.push({ t: ' ', s: a[a.length - suf + k], o: a.length - suf + k + 1, n: b.length - suf + k + 1 });
    return out;
  }

  /** Keep changed lines plus 3 lines of context, with gaps marked. */
  function hunks(rows, ctx = 3) {
    const keep = new Array(rows.length).fill(false);
    rows.forEach((r, i) => { if (r.t !== ' ') for (let k = Math.max(0, i - ctx); k <= Math.min(rows.length - 1, i + ctx); k++) keep[k] = true; });
    const out = [];
    let gap = false;
    rows.forEach((r, i) => { if (keep[i]) { if (gap && out.length) out.push({ t: '…' }); gap = false; out.push(r); } else gap = true; });
    return out;
  }

  function stats(rows) { let add = 0, del = 0; for (const r of rows) { if (r.t === '+') add++; else if (r.t === '-') del++; } return { add, del }; }

  function html(oldText, newText, { max = 400 } = {}) {
    const rows = hunks(diff(oldText, newText));
    const st = stats(rows);
    const shown = rows.slice(0, max);
    const body = shown.map((r) => r.t === '…'
      ? '<tr class="gap"><td colspan="3">⋯</td></tr>'
      : `<tr class="${r.t === '+' ? 'add' : r.t === '-' ? 'del' : 'ctx'}"><td class="ln">${r.t === '+' ? '' : r.o ?? ''}</td><td class="ln">${r.t === '-' ? '' : r.n ?? ''}</td><td class="code"><span class="sg">${r.t === ' ' ? ' ' : r.t}</span>${window.esc(r.s)}</td></tr>`).join('');
    const more = rows.length > max ? `<tr class="gap"><td colspan="3">${rows.length - max} more lines</td></tr>` : '';
    return { html: `<table class="diff">${body}${more}</table>`, ...st };
  }

  window.linediff = { diff, hunks, stats, html };
})();
