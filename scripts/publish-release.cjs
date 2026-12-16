const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const packageName = name => /^[\w.+-]+\.(?:deb|tar\.gz|exe|zip|dmg|AppImage)$/.test(name);
const digestOf = file => new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  const stream = fs.createReadStream(file);
  stream.on('error', reject);
  stream.on('data', chunk => hash.update(chunk));
  stream.on('end', () => resolve(hash.digest('hex')));
});
const assetDigest = asset => /^sha256:([a-f0-9]{64})$/.exec(asset.digest || '')?.[1];
const PRODUCTS = {
  'arara-code': { title: 'Arara Code', app: 'Arara Code', mac: /^AraraCode-darwin-(?:x64|arm64)-[\d.]+\.dmg$/, deb: 'arara-code', uninstall: true },
  'arara-code-rs': { title: 'Arara Code RS', app: 'Arara Code RS', mac: /^AraraCodeRS-darwin-(?:x64|arm64)-[\d.]+\.dmg$/, deb: 'arara-code-rs', uninstall: false },
};
function releaseProduct(name = 'arara-code') {
  const product = PRODUCTS[name];
  if (!product) throw new Error(`Unknown release product: ${name}`);
  return product;
}

function releaseNotes(version, names, changelog, prerelease, product = releaseProduct()) {
  const sections = [...changelog.matchAll(/^## \[([^\]]+)\][^\n]*\n([\s\S]*?)(?=^## \[|(?![\s\S]))/gm)];
  const changes = sections.find(s => s[1] === version) || sections.find(s => s[1] === 'Não lançado');
  const lines = [prerelease ? 'Versão de teste.' : `${product.title} ${version}.`, '', changes?.[2].trim() || '', '',
    'Os arquivos de cada plataforma aparecem aqui assim que o respectivo build termina.',
    'Confira os downloads disponíveis abaixo; outras plataformas ainda podem estar em processamento.', ''];
  if (names.some(n => n.endsWith('.deb'))) lines.push(
    '### Instalar ou atualizar (Ubuntu/Debian)', 'Baixe o `.deb` abaixo e rode:', '',
    `    sudo apt install ./${product.deb}_${version}_amd64.deb`, '',
    'Para atualizar, é o mesmo comando com o arquivo novo. Suas configurações ficam.', '',
    ...(product.uninstall ? ['### Desinstalar', '', `    ${product.deb}-uninstall          # mantém configurações`,
      `    ${product.deb}-uninstall --all    # apaga tudo`, ''] : []));
  if (names.some(n => n.endsWith('.AppImage'))) lines.push(
    '### Linux (AppImage, opcional)',
    'Você pode escolher o AppImage em vez do `.deb`. Marque o arquivo como executável e abra:', '',
    `    chmod +x AraraCode-linux-x64-${version}.AppImage`,
    `    ./AraraCode-linux-x64-${version}.AppImage`, '',
    'Para atualizar, feche o Arara Code e substitua o AppImage anterior pelo novo, mantendo o local e o nome usados no seu atalho. As configurações ficam.',
    'Use uma distribuição compatível com o Electron incluído. Se faltar FUSE, execute com `APPIMAGE_EXTRACT_AND_RUN=1`.', '');
  if (names.some(n => n.endsWith('.exe'))) lines.push(
    '### Windows (teste)',
    `Baixe \`AraraCodeSetup-x64-${version}.exe\` (todos os usuários) e execute.`,
    'Se você usava o UserSetup, feche o Arara Code e desinstale a instalação antiga nas Configurações do Windows, preservando os dados, antes de executar este instalador.',
    'Também há o `.zip`, sem instalar. O instalador ainda não é assinado: o Windows pode avisar.', '');
  const mac = names.filter(n => n.includes('-darwin-'));
  if (mac.length) lines.push('### macOS (teste)',
    ...mac.map(n => `Baixe \`${n}\` (${n.includes('-arm64-') ? 'Apple Silicon' : 'Intel'}).`),
    mac.some(n => n.endsWith('.dmg')) ? `Abra o DMG e arraste ${product.app} para Aplicativos. O app não é notarizado. Na primeira vez, rode no Terminal:` : 'Descompacte e arraste o app para Aplicativos. O app não é notarizado. Na primeira vez, rode no Terminal:', '',
    `    xattr -cr "/Applications/${product.app}.app"`, '');
  return lines.join('\n');
}

async function publish({ env = process.env, dist = 'dist', changelog = 'CHANGELOG.md',
  gh = args => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), retryMs = 5000 } = {}) {
  const version = env.RELEASE_VERSION;
  const repo = env.GITHUB_REPOSITORY;
  const sha = env.RELEASE_SOURCE_SHA || env.GITHUB_SHA;
  const prerelease = env.PRERELEASE !== 'false';
  const product = releaseProduct(env.RELEASE_PRODUCT || undefined);
  if (env.GITHUB_REF !== 'refs/heads/main') throw new Error('Releases are allowed only from main');
  if (!/^\d+\.\d+\.\d+$/.test(version || '') || !/^[\w.-]+\/[\w.-]+$/.test(repo || '') || !/^[a-f0-9]{40}$/.test(sha || '')) {
    throw new Error('Invalid release version, repository or commit');
  }
  const files = fs.readdirSync(dist).filter(name => name !== 'SHA256SUMS').sort();
  if (!files.length || files.some(name => /UserSetup/i.test(name) || name.includes('-darwin-') && !product.mac.test(name) || !packageName(name) || !name.includes(version) || !fs.statSync(path.join(dist, name)).isFile())) {
    throw new Error('Expected only packages for this version in dist');
  }
  const hashes = new Map();
  for (const name of files) hashes.set(name, await digestOf(path.join(dist, name)));
  const endpoint = `repos/${repo}/releases`;
  const list = resource => {
    const items = [];
    for (let page = 1; ; page++) {
      const batch = JSON.parse(gh(['api', `${resource}?per_page=100&page=${page}`]));
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  };
  const readRelease = () => {
    const matches = list(endpoint).filter(release => release.tag_name === version);
    if (matches.length > 1) throw new Error(`Multiple releases found for ${version}; review duplicate drafts before publishing`);
    return matches[0];
  };
  const assetsFor = release => list(`${endpoint}/${release.id}/assets`);
  const findRelease = async attempts => {
    for (let attempt = 1; ; attempt++) {
      const found = readRelease();
      if (found || attempt >= attempts) return found;
      await sleep(retryMs);
    }
  };
  let release = await findRelease(3);
  if (release && (release.target_commitish !== sha || release.immutable || release.prerelease !== prerelease)) {
    throw new Error('Existing release has a different commit, immutability or prerelease setting');
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'arara-release-'));
  try {
    const notes = path.join(scratch, 'release-notes.md');
    const changes = fs.existsSync(changelog) ? fs.readFileSync(changelog, 'utf8') : '';
    fs.writeFileSync(notes, releaseNotes(version, files, changes, prerelease, product));
    if (!release) {
      gh(['release', 'create', version, '--repo', repo, '--target', sha, '--draft',
        '--title', `${product.title} ${version}`, '--notes-file', notes, ...(prerelease ? ['--prerelease'] : [])]);
      release = await findRelease(12);
      if (!release) throw new Error(`Draft ${version} was created but is not listed yet; rerun this job to resume it`);
    }
    let assets = assetsFor(release);
    const hashOfAsset = async asset => {
      const digest = assetDigest(asset);
      if (digest) return digest;
      const dir = fs.mkdtempSync(path.join(scratch, 'asset-'));
      gh(['release', 'download', version, '--repo', repo, '--pattern', asset.name, '--dir', dir]);
      return digestOf(path.join(dir, asset.name));
    };
    for (const name of files) {
      const existing = assets.find(a => a.name === name && a.state === 'uploaded');
      if (existing) {
        if (await hashOfAsset(existing) !== hashes.get(name)) throw new Error(`Refusing to replace different published bytes: ${name}`);
        continue;
      }
      const starter = assets.find(a => a.name === name && a.state === 'starter');
      if (starter) gh(['api', '--method', 'DELETE', `${endpoint}/assets/${starter.id}`]);
      gh(['release', 'upload', version, path.join(dist, name), '--repo', repo]);
    }
    assets = assetsFor(release).filter(a => a.state === 'uploaded' && packageName(a.name) && a.name.includes(version));
    assets.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    const sums = [];
    for (const asset of assets) {
      const hash = await hashOfAsset(asset);
      if (hashes.has(asset.name) && hashes.get(asset.name) !== hash) throw new Error(`Uploaded digest mismatch: ${asset.name}`);
      sums.push(`${hash}  ${asset.name}\n`);
    }
    if (files.some(name => !assets.some(a => a.name === name))) throw new Error('Uploaded package is missing from the release');
    const checksums = path.join(scratch, 'SHA256SUMS');
    fs.writeFileSync(checksums, sums.join(''));
    gh(['release', 'upload', version, checksums, '--repo', repo, '--clobber']);
    fs.writeFileSync(notes, releaseNotes(version, assets.map(a => a.name), changes, prerelease, product));
    gh(['release', 'edit', version, '--repo', repo, '--notes-file', notes, ...(release.draft ? ['--draft=false'] : [])]);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { publish, releaseNotes, releaseProduct };
if (require.main === module) publish().catch(error => {
  console.error(error.stderr?.toString() || error.message);
  process.exitCode = 1;
});
