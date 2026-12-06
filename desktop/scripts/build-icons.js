/**
 * Build the Windows icon set from the owner-supplied Scrinus app
 * icon. The artwork is copied/resampled mechanically — never
 * redrawn, recoloured or restyled (PRD v1 §5.1: the logo stays
 * original). Source: assets/scrinus-app-icon.png (512×512).
 *
 * Produces:
 *   build/icon.png — byte copy of the source (window/taskbar icon)
 *   build/icon.ico — multi-resolution Windows icon for the
 *                    installer + executable
 */

const fs = require('fs');
const path = require('path');

async function main() {
  const source = path.join(__dirname, '..', '..', 'assets', 'scrinus-app-icon.png');
  const buildDir = path.join(__dirname, '..', 'build');
  fs.mkdirSync(buildDir, { recursive: true });

  const pngOut = path.join(buildDir, 'icon.png');
  fs.copyFileSync(source, pngOut);
  console.log(`icon.png copied from ${path.relative(process.cwd(), source)}`);

  const pngToIcoModule = require('png-to-ico');
  const pngToIco = pngToIcoModule.default || pngToIcoModule;
  const ico = await pngToIco(source);
  const icoOut = path.join(buildDir, 'icon.ico');
  fs.writeFileSync(icoOut, ico);
  console.log(`icon.ico written (${ico.length} bytes)`);
}

main().catch((err) => {
  console.error('Icon build failed:', err);
  process.exit(1);
});
