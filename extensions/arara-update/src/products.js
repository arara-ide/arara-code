'use strict';

const ELECTRON = 'arara-code';
const RS = 'arara-code-rs';
const RS_REPOSITORY = 'arara-ide/arara-code-rs';

const PRODUCTS = {
  [ELECTRON]: { repository: 'arara-ide/arara-code', name: 'Arara Code' },
  'arara-vibes': { repository: 'arara-ide/arara-vibes', name: 'Arara Vibes' },
  [RS]: { repository: RS_REPOSITORY, name: 'Arara Code RS' },
};

function productInfo(product) {
  if (!Object.hasOwn(PRODUCTS, product)) throw new Error('Unknown product');
  return PRODUCTS[product];
}

function productId(manifest) {
  return manifest?.applicationName === RS ? RS : ELECTRON;
}

const releasesApi = (product, suffix = '?per_page=100') => `https://api.github.com/repos/${productInfo(product).repository}/releases${suffix}`;
const releaseDownload = product => `https://github.com/${productInfo(product).repository}/releases/download/`;

module.exports = { ELECTRON, PRODUCTS, RS, RS_REPOSITORY, productId, productInfo, releaseDownload, releasesApi };
