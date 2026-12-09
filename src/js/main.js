// importing Hummingbird also wires up every data-bs-* component on the page
import '@hummingbirdui/hummingbird';

/* ---------- Customer reviews ---------- */

// prev / next buttons scroll the review row by one card
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-review-scroll]');
  if (!button) return;
  const row = document.querySelector('[data-review-row]');
  const card = row?.firstElementChild;
  if (!card) return;
  const step = card.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap);
  row.scrollBy({ left: step * Number(button.dataset.reviewScroll), behavior: 'smooth' });
});

/* ---------- Auth forms ---------- */

// <button data-password-toggle="#inputId"> shows/hides the password; icons swap via [data-visible]
document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-password-toggle]');
  if (!button) return;
  const input = document.querySelector(button.dataset.passwordToggle);
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  button.toggleAttribute('data-visible', visible);
  button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
});

/* ---------- Demo links ---------- */

// placeholder links (href="#") shouldn't jump to the top of the page
document.addEventListener('click', (event) => {
  if (event.target.closest('a[href="#"]')) event.preventDefault();
});
