const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export function formatNumber(v, decimals = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) {
    return (0).toLocaleString('th-TH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return n.toLocaleString('th-TH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatTHB(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '฿0.00';
  const sign = n < 0 ? '-' : '';
  return `${sign}฿${formatNumber(Math.abs(n), 2)}`;
}

export function formatUSD(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  return `${sign}$${formatNumber(Math.abs(n), 2)}`;
}

export function formatStockPrice(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  return `${sign}$${formatNumber(Math.abs(n), 2)}`;
}

export function formatShares(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  });
}

export function formatFxRate(v) {
  return formatNumber(v, 2);
}

export function formatNav(v) {
  return formatNumber(v, 4);
}

export function formatUnits(v) {
  return formatNumber(v, 4);
}

export function formatPercent(v, signed = false) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0.00%';
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatNumber(n, 2)}%`;
}

export function formatDateTH(isoDate) {
  if (!isoDate) return '-';

  let dateObj = null;
  if (typeof isoDate === 'object' && typeof isoDate.toDate === 'function') {
    dateObj = isoDate.toDate();
  } else if (isoDate instanceof Date) {
    dateObj = isoDate;
  } else if (typeof isoDate === 'string') {
    const trimmed = isoDate.trim();
    if (!trimmed) return '-';
    // Handle YYYY-MM-DD safely without UTC shift
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      const year = Number(ymdMatch[1]);
      const month = Number(ymdMatch[2]) - 1;
      const day = Number(ymdMatch[3]);
      dateObj = new Date(year, month, day);
    } else {
      dateObj = new Date(trimmed);
    }
  } else {
    dateObj = new Date(isoDate);
  }

  if (!dateObj || Number.isNaN(dateObj.getTime())) {
    return String(isoDate);
  }

  const day = dateObj.getDate();
  const month = THAI_MONTHS_SHORT[dateObj.getMonth()];
  const buddhistYear = dateObj.getFullYear() + 543;
  return `${day} ${month} ${buddhistYear}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'success') {
  if (typeof document === 'undefined') return;

  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'fixed bottom-5 end-5 z-50 flex flex-col gap-2';
    document.body.appendChild(container);
  }

  const styles = {
    success: 'bg-success text-white border-success',
    error: 'bg-danger text-white border-danger',
    danger: 'bg-danger text-white border-danger',
    warning: 'bg-warning text-dark border-warning',
    info: 'bg-info text-white border-info',
  };

  const colorClass = styles[type] || styles.success;
  const toast = document.createElement('div');
  toast.setAttribute('role', 'status');
  toast.className = `pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition-all duration-300 ${colorClass}`;
  toast.innerHTML = `<span class="flex-1">${escapeHtml(message)}</span><button type="button" class="ms-2 opacity-80 hover:opacity-100" aria-label="Close">&times;</button>`;

  const removeToast = () => {
    toast.classList.add('opacity-0', 'translate-y-2');
    window.setTimeout(() => toast.remove(), 250);
  };

  const closeBtn = toast.querySelector('button');
  if (closeBtn) {
    closeBtn.addEventListener('click', removeToast);
  }

  container.appendChild(toast);
  window.setTimeout(removeToast, 4000);
}
