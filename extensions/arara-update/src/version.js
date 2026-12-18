'use strict';

const { RS } = require('./products');
const versionPattern = /^\d+\.\d+\.\d+$/;
const releaseVersionPattern = /^\d+\.\d+\.\d{5}$/;

function newerVersion(candidate, current) {
  if (!versionPattern.test(candidate) || !versionPattern.test(current)) return false;
  const a = candidate.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function productVersion(productJson) {
  try {
    const { applicationName, version } = JSON.parse(productJson);
    const pattern = applicationName === RS ? versionPattern : releaseVersionPattern;
    return typeof version === 'string' && pattern.test(version) ? version : null;
  } catch {
    return null;
  }
}

module.exports = { versionPattern, newerVersion, productVersion };
