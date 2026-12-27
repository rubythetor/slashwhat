/*! © 2026 slashwhat. MIT License. */
// input-validation.js — Shared input validation styling.
// Applies real-time red/green visual feedback on form inputs based on
// validity. Extracted so both the hero animation and the forest input row
// share identical validation behavior without duplicating code.

import { validateSectionId } from '../api/commands.js';
import { parseSubnetInput } from '../core/parse.js';
import { Subnet } from '../core/subnet.js';
import { setInputFeedback } from '../ui/input-feedback.js';

// Keep both Add fields correctable and explain rejection beyond a color change.
export function applySubnetValidation(input, submitted = false) {
  const val = input.value.trim();
  if (!val) {
    input.classList.remove('input-valid', 'input-invalid');
    setInputFeedback(input, submitted ? 'Enter an IPv4 or IPv6 subnet in CIDR notation, for example 192.0.2.0/24.' : '');
    return;
  }
  try {
    const { addr, prefix } = parseSubnetInput(val);
    new Subnet(addr, prefix);
    input.classList.add('input-valid');
    input.classList.remove('input-invalid');
    setInputFeedback(input);
  } catch {
    input.classList.add('input-invalid');
    input.classList.remove('input-valid');
    setInputFeedback(input, 'Enter a valid IPv4 or IPv6 address and prefix, for example 192.0.2.0/24 or 2001:db8::/64.');
  }
}

// Keep the optional field neutral until the user starts entering an ID.
export function applyDigitValidation(input) {
  const val = input.value;
  if (!val) {
    input.classList.remove('input-valid', 'input-invalid');
    return;
  }
  if (!validateSectionId(val)) {
    input.classList.add('input-valid');
    input.classList.remove('input-invalid');
  } else {
    input.classList.add('input-invalid');
    input.classList.remove('input-valid');
  }
}

// Apply length-based validation: green when within limit, red when over,
// neutral when empty. Used for name fields.
export function applyLengthValidation(input, max) {
  const val = input.value;
  if (!val) {
    input.classList.remove('input-valid', 'input-invalid');
    return;
  }
  if (val.length <= max) {
    input.classList.add('input-valid');
    input.classList.remove('input-invalid');
  } else {
    input.classList.add('input-invalid');
    input.classList.remove('input-valid');
  }
}
