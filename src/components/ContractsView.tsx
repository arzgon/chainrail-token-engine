import React, { useEffect, useState } from 'react';
import { Copy, Check, Download, FileCode2 } from 'lucide-react';
import { api } from '../api';

export const ContractsView: React.FC = () => {
  const [contracts, setContracts] = useState<Record<string, string>>({});
  const [selectedFile, setSelectedFile] = useState<string>('MultiTokenFactory.sol');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .getContracts()
      .then((res) => {
        setContracts(res.contracts);
        const keys = Object.keys(res.contracts);
        if (keys.length > 0 && !res.contracts[selectedFile]) {
          setSelectedFile(keys[0]);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const code = contracts[selectedFile] || '';

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedFile;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Smart Contracts (EVM Solidity &amp; TRON TVM)
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Inspect and export every core contract in <code className="font-mono text-xs">/contracts</code>,
          including the custom <code className="font-mono text-xs">SponsorRelayerVault.sol</code> (replacing external Paymasters)
          and <code className="font-mono text-xs">TronTRC20AndSponsor.sol</code> for TRON.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-3 space-y-2">
          {Object.keys(contracts).map((file) => (
            <button
              key={file}
              onClick={() => setSelectedFile(file)}
              className={`w-full text-left px-4 py-3 rounded-xl border text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                selectedFile === file
                  ? 'bg-white border-blue-600 text-blue-700 ring-1 ring-blue-600'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileCode2 className="w-4 h-4 shrink-0" />
              <span className="font-mono text-xs truncate">{file}</span>
            </button>
          ))}

          <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 space-y-2.5 mt-4">
            <div className="font-semibold text-slate-900">Deployment Hints</div>
            <p>
              <strong>Polygon Amoy / Base Sepolia:</strong> Deploy <code className="font-mono">MultiTokenFactory</code>,{' '}
              <code className="font-mono">SponsorRelayerVault</code>, and <code className="font-mono">EscrowSettlementRouter</code> using Foundry:
            </p>
            <pre className="p-2.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto">
{`forge create contracts/SponsorRelayerVault.sol:SponsorRelayerVault \\
  --rpc-url https://rpc-amoy.polygon.technology \\
  --constructor-args $ADMIN_ADDR`}
            </pre>
            <p>
              <strong>TRON Nile / Mainnet:</strong> Compile <code className="font-mono">TronTRC20AndSponsor.sol</code> with TronBox (`solc 0.8.20`) and stake TRX on your Sponsor wallet for Energy delegation.
            </p>
          </div>
        </div>

        <div className="lg:col-span-9 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <span className="font-mono text-xs font-semibold text-slate-800">{selectedFile}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Source'}
              </button>
              <button
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download .sol
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-slate-500">Loading Solidity contract source...</div>
          ) : (
            <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed max-h-[640px]">
              {code}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
