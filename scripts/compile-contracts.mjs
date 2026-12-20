import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const rootDir = process.cwd();
const contractsDir = path.join(rootDir, 'contracts');
const outputPath = path.join(rootDir, 'server', 'compiledContracts.json');

const TARGET_FILES = [
  'ChainRailERC20.sol',
  'MultiTokenFactory.sol',
  'EscrowSettlementRouter.sol',
  'SponsorRelayerVault.sol',
  'ArzRailOmnichain.sol',
];

const sources = {};
for (const file of TARGET_FILES) {
  const fullPath = path.join(contractsDir, file);
  sources[file] = { content: fs.readFileSync(fullPath, 'utf8') };
}

function findImports(importPath) {
  if (importPath.startsWith('@openzeppelin/')) {
    const resolved = path.join(rootDir, 'node_modules', importPath);
    if (fs.existsSync(resolved)) {
      return { contents: fs.readFileSync(resolved, 'utf8') };
    }
  }
  const cleanRel = importPath.replace(/^\.\//, '');
  const localPath = path.join(contractsDir, cleanRel);
  if (fs.existsSync(localPath)) {
    return { contents: fs.readFileSync(localPath, 'utf8') };
  }
  return { error: `File not found: ${importPath}` };
}

const input = {
  language: 'Solidity',
  sources,
  settings: {
    viaIR: true,
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'cancun',
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode.object'],
      },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));

if (output.errors) {
  const fatal = output.errors.filter((e) => e.severity === 'error');
  if (fatal.length > 0) {
    console.error('Solidity compilation errors:');
    for (const err of fatal) {
      console.error(err.formattedMessage || err.message);
    }
    process.exit(1);
  }
}

const bundle = {
  compilerVersion: solc.version(),
  compiledAt: new Date().toISOString(),
  contracts: {},
};

const wanted = [
  ['ChainRailERC20.sol', 'ChainRailERC20'],
  ['MultiTokenFactory.sol', 'MultiTokenFactory'],
  ['EscrowSettlementRouter.sol', 'EscrowSettlementRouter'],
  ['SponsorRelayerVault.sol', 'SponsorRelayerVault'],
  ['ArzRailOmnichain.sol', 'ArzRailHomeLockbox'],
  ['ArzRailOmnichain.sol', 'ArzRailSatelliteOFT'],
];

for (const [file, name] of wanted) {
  const artifact = output.contracts?.[file]?.[name];
  if (!artifact || !artifact.evm?.bytecode?.object) {
    throw new Error(`Missing bytecode for ${name} in ${file}`);
  }
  bundle.contracts[name] = {
    abi: artifact.abi,
    bytecode: `0x${artifact.evm.bytecode.object}`,
  };
}

const TRON_FILES = ['TronTRC20AndSponsor.sol', 'TronOmnichainVault.sol'];

const tronSources = {};
for (const file of TRON_FILES) {
  const fullPath = path.join(contractsDir, file);
  tronSources[file] = { content: fs.readFileSync(fullPath, 'utf8') };
}

const tronInput = {
  language: 'Solidity',
  sources: tronSources,
  settings: {
    viaIR: false,
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode.object'],
      },
    },
  },
};

const tronOutput = JSON.parse(solc.compile(JSON.stringify(tronInput), { import: findImports }));
if (tronOutput.errors) {
  const fatal = tronOutput.errors.filter((e) => e.severity === 'error');
  if (fatal.length > 0) {
    console.error('TRON Solidity compilation errors:');
    for (const err of fatal) {
      console.error(err.formattedMessage || err.message);
    }
    process.exit(1);
  }
}

const tronWanted = [
  ['TronTRC20AndSponsor.sol', 'ChainRailTRC20'],
  ['TronTRC20AndSponsor.sol', 'TronTokenFactory'],
  ['TronOmnichainVault.sol', 'TronSatelliteOFT'],
];

for (const [file, name] of tronWanted) {
  const artifact = tronOutput.contracts?.[file]?.[name];
  if (!artifact || !artifact.evm?.bytecode?.object) {
    throw new Error(`Missing TRON bytecode for ${name} in ${file}`);
  }
  bundle.contracts[name] = {
    abi: artifact.abi,
    bytecode: `0x${artifact.evm.bytecode.object}`,
  };
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(bundle, null, 2), 'utf8');
console.log(
  `Compiled ${wanted.length + tronWanted.length} Solidity contracts (EVM + TRON TVM) to ${path.relative(rootDir, outputPath)} (solc ${bundle.compilerVersion})`
);
