import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  MessageSquareText,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { formatMoney } from '../core/currencies.js';
import { normalizeSafeHttpUrl } from '../core/utils.js';
import {
  buildReportCsv,
  buildWhatsAppSummary,
  exportActivityJson,
  triggerTextDownload,
} from '../core/export.js';
import { buildRoomHash } from '../sync/crypto.js';
import { encodeSnapshotToHashParam, MAX_SNAPSHOT_PARAM_LEN } from '../sync/docModel.js';

export default function ReportTab({
  lang,
  doc,
  model,
  report,
  roomId,
  secretKey,
  onChangeMode,
  onChangeCoordinator,
  onToggleTransferSettled,
}) {
  const [includePayInfo, setIncludePayInfo] = useState(true);
  const [includeSnapshotBackup, setIncludeSnapshotBackup] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');
  const baseCurrency = report.summary.baseCurrency;
  const mode = report.summary.settlementMode;

  const snapshotMeta = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const liveUrl = `${base}${buildRoomHash(roomId, secretKey)}`;
    if (!doc) {
      return { liveUrl, snapshotUrl: '', snapshotKb: 0, snapshotTooLarge: true };
    }
    try {
      const param = encodeSnapshotToHashParam(doc);
      const kb = Number((param.length / 1024).toFixed(1));
      if (param.length <= MAX_SNAPSHOT_PARAM_LEN) {
        return {
          liveUrl,
          snapshotUrl: `${base}${buildRoomHash(roomId, secretKey, param)}`,
          snapshotKb: kb,
          snapshotTooLarge: false,
        };
      }
      return { liveUrl, snapshotUrl: '', snapshotKb: kb, snapshotTooLarge: true };
    } catch {
      return { liveUrl, snapshotUrl: '', snapshotKb: 0, snapshotTooLarge: true };
    }
  }, [doc, model, roomId, secretKey]);

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const handleCopyWhatsApp = () => {
    const useSnapshot = includeSnapshotBackup && !snapshotMeta.snapshotTooLarge && Boolean(snapshotMeta.snapshotUrl);
    const shareUrl = useSnapshot ? snapshotMeta.snapshotUrl : snapshotMeta.liveUrl;
    const text = buildWhatsAppSummary(report, model, {
      lang,
      shareUrl,
      includePaymentInfo: includePayInfo,
      isSnapshotBackup: useSnapshot,
    });
    copyText(text, 'wa');
  };

  const handleExportCsv = () => {
    const csv = buildReportCsv(report, model);
    const safeName = (model.activity.name || 'splitledger').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    triggerTextDownload(`${safeName}_report.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = exportActivityJson(model);
    const safeName = (model.activity.name || 'splitledger').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    triggerTextDownload(`${safeName}_backup.json`, json, 'application/json;charset=utf-8');
  };

  return (
    <div className="report-stack animate-in">
      {/* Controls */}
      <div className="report-controls-grid">
        <div className="surface-card">
          <div className="surface-card-body">
            <div className="field-label" style={{ marginBottom: 8 }}>
              {t(lang, 'settlementModeLabel')}
            </div>
            <div className="segmented-control">
              <button
                id="btn-mode-coordinator"
                type="button"
                className={mode === 'coordinator' ? 'active' : ''}
                onClick={() => onChangeMode('coordinator')}
              >
                {t(lang, 'modeCoordinator')}
              </button>
              <button
                id="btn-mode-direct"
                type="button"
                className={mode === 'direct' ? 'active' : ''}
                onClick={() => onChangeMode('direct')}
              >
                {t(lang, 'modeDirect')}
              </button>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--ink-600)' }}>
              {mode === 'coordinator' ? t(lang, 'modeCoordinatorHint') : t(lang, 'modeDirectHint')}
            </p>
          </div>
        </div>

        {mode === 'coordinator' && (
          <div className="surface-card">
            <div className="surface-card-body">
              <div className="field">
                <label htmlFor="select-coordinator">{t(lang, 'coordinatorLabel')}</label>
                <select
                  id="select-coordinator"
                  className="select"
                  value={report.summary.coordinatorPersonId}
                  onChange={(e) => onChangeCoordinator(e.target.value)}
                >
                  {model.people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </div>
              {report.summary.suggestedCoordinatorId &&
                report.summary.suggestedCoordinatorId !== report.summary.coordinatorPersonId && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 8 }}>
                    <span style={{ fontSize: 12.5, color: 'var(--ink-600)' }}>
                      {t(lang, 'coordinatorAutoSuggest', {
                        name: report.summary.suggestedCoordinatorName,
                      })}
                    </span>
                    <button
                      type="button"
                      className="btn btn-soft btn-sm"
                      onClick={() => onChangeCoordinator(report.summary.suggestedCoordinatorId)}
                    >
                      {t(lang, 'applySuggested')}
                    </button>
                  </div>
                )}
            </div>
          </div>
        )}
      </div>

      {/* KPI Tiles */}
      <div className="report-summary-grid">
        <div className="kpi-tile">
          <div className="kpi-label">{t(lang, 'summaryActivity')}</div>
          <div className="kpi-value" style={{ fontSize: 15 }}>
            {report.summary.name}
          </div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">{t(lang, 'summaryTotal')}</div>
          <div className="kpi-value num">{formatMoney(report.summary.totalBaseMinor, baseCurrency)}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">{t(lang, 'summaryCurrency')}</div>
          <div className="kpi-value">{baseCurrency}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">{t(lang, 'summaryTransfers')}</div>
          <div className="kpi-value num">{report.transferRows.length}</div>
        </div>
      </div>

      {/* Final Transfers Card */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h2>{t(lang, 'finalTransfersTitle')}</h2>
          <span className="badge badge-mint num">
            {mode === 'coordinator' ? t(lang, 'modeCoordinator') : t(lang, 'modeDirect')}
          </span>
        </div>
        {report.transferRows.length === 0 ? (
          <div className="surface-card-body" style={{ textAlign: 'center', color: 'var(--mint-700)', fontWeight: 600 }}>
            {t(lang, 'noTransfersNeeded')}
          </div>
        ) : (
          <div className="transfer-list">
            {report.transferRows.map((tr) => (
              <div key={tr.key} className={`transfer-row ${tr.isSettled ? 'settled' : ''}`}>
                <div>
                  <div className="transfer-route">
                    <span>{tr.fromName}</span>
                    <ArrowRight size={16} style={{ color: 'var(--ink-400)' }} />
                    <span>{tr.toName}</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5, alignItems: 'center' }}>
                    <span className={`badge ${tr.type === 'payout' ? 'badge-ice' : 'badge-mint'}`}>
                      {tr.type === 'collect'
                        ? t(lang, 'transferCollect')
                        : tr.type === 'payout'
                          ? t(lang, 'transferPayout')
                          : t(lang, 'transferDirect')}
                    </span>
                    {tr.type !== 'payout' && tr.fromCoveredNames?.length > 0 && (
                      <span className="badge badge-ice badge-wrap">
                        {t(lang, 'transferIncludesProxy', { names: tr.fromCoveredNames.join(', ') })}
                      </span>
                    )}
                    {tr.toFpsId && (
                      <button
                        type="button"
                        className="badge badge-neutral"
                        style={{ cursor: 'pointer', border: '1px solid var(--border)' }}
                        onClick={() => copyText(tr.toFpsId, `fps-${tr.key}`)}
                      >
                        <Copy size={11} />
                        {copiedKey === `fps-${tr.key}`
                          ? t(lang, 'copied')
                          : `${t(lang, 'copyFps')}: ${tr.toFpsId}`}
                      </button>
                    )}
                    {(() => {
                      const safePaymeUrl = normalizeSafeHttpUrl(tr.toPaymeUrl);
                      if (!safePaymeUrl) return null;
                      return (
                        <a
                          className="badge badge-danger"
                          href={safePaymeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={11} /> {t(lang, 'openPayMe')}
                        </a>
                      );
                    })()}
                  </div>
                </div>

                <div className="transfer-right">
                  <span className="transfer-amount num">
                    {formatMoney(tr.amountMinor, baseCurrency)}
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${tr.isSettled ? 'btn-mint' : 'btn-secondary'}`}
                    onClick={() => onToggleTransferSettled(tr.key, !tr.isSettled)}
                  >
                    <Check size={14} />
                    {tr.isSettled ? t(lang, 'markPaid') : t(lang, 'unmarkPaid')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Final Balance by Person Audit Table */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h2>{t(lang, 'finalBalanceTitle')}</h2>
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t(lang, 'colPerson')}</th>
                <th className="align-right">{t(lang, 'colOriginalShare')}</th>
                <th className="align-right">{t(lang, 'colPaid')}</th>
                <th className="align-right">{t(lang, 'colFinalResp')}</th>
                <th className="align-right">{t(lang, 'colNetBalance')}</th>
                <th>{t(lang, 'colStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {report.balanceRows.map((row) => (
                <tr key={row.personId}>
                  <td>
                    <div style={{ fontWeight: 700, color: 'var(--navy-900)' }}>{row.personName}</div>
                    {row.proxyPayerName && (
                      <div className="exp-sub-badges">
                        <span className="badge badge-ice">
                          {t(lang, 'coveredByTag', { name: row.proxyPayerName })}
                        </span>
                      </div>
                    )}
                    {row.coveredPersonNames.length > 0 && (
                      <div className="exp-sub-badges">
                        <span className="badge badge-navy badge-wrap">
                          {t(lang, 'coversTag', { names: row.coveredPersonNames.join(', ') })}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="align-right num">{formatMoney(row.originalShareMinor, baseCurrency)}</td>
                  <td className="align-right num">{formatMoney(row.paidMinor, baseCurrency)}</td>
                  <td className="align-right num">{formatMoney(row.finalResponsibilityMinor, baseCurrency)}</td>
                  <td
                    className={`align-right num ${
                      row.netMinor > 0 ? 'net-positive' : row.netMinor < 0 ? 'net-negative' : 'net-zero'
                    }`}
                  >
                    {formatMoney(row.netMinor, baseCurrency, { signed: row.netMinor > 0 })}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        row.status === 'Receivable'
                          ? 'badge-ice'
                          : row.status === 'Payable'
                            ? 'badge-danger'
                            : 'badge-mint'
                      }`}
                    >
                      {row.status === 'Receivable'
                        ? t(lang, 'statusReceivable')
                        : row.status === 'Payable'
                          ? t(lang, 'statusPayable')
                          : t(lang, 'statusSettled')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.summary.reconciled && (
          <div className="surface-card-body" style={{ borderTop: '1px solid #e8eef4', paddingTop: 10, paddingBottom: 10 }}>
            <span className="reconcile-note">
              <CheckCircle2 size={14} /> {t(lang, 'reconciledOk')}
            </span>
          </div>
        )}
      </div>

      {/* Export & Copy Actions */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h3>{t(lang, 'actionsTitle')}</h3>
        </div>
        <div className="surface-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={includePayInfo}
              onChange={(e) => setIncludePayInfo(e.target.checked)}
            />
            {t(lang, 'includePayInfo')}
          </label>
          <div className="snapshot-option-row">
            <label className="checkbox-row">
              <input
                id="chk-include-snapshot"
                type="checkbox"
                checked={includeSnapshotBackup}
                onChange={(e) => setIncludeSnapshotBackup(e.target.checked)}
              />
              {t(lang, 'includeSnapshotBackup')}
            </label>
            {includeSnapshotBackup && (
              snapshotMeta.snapshotTooLarge ? (
                <span className="badge badge-amber" id="badge-snapshot-status">
                  {t(lang, 'snapshotBackupFallback')}
                </span>
              ) : (
                <span className="badge badge-mint num" id="badge-snapshot-status">
                  {t(lang, 'snapshotBackupReady', { kb: snapshotMeta.snapshotKb })}
                </span>
              )
            )}
          </div>
          <div className="report-actions-row">
            <button
              id="btn-copy-whatsapp"
              type="button"
              className="btn btn-mint"
              onClick={handleCopyWhatsApp}
            >
              {copiedKey === 'wa' ? <Check size={16} /> : <MessageSquareText size={16} />}
              {copiedKey === 'wa' ? t(lang, 'copied') : t(lang, 'copyWhatsApp')}
            </button>
            <button
              id="btn-export-csv"
              type="button"
              className="btn btn-secondary"
              onClick={handleExportCsv}
            >
              <Download size={16} />
              {t(lang, 'exportCsv')}
            </button>
            <button
              id="btn-export-json"
              type="button"
              className="btn btn-secondary"
              onClick={handleExportJson}
            >
              <FileJson size={16} />
              {t(lang, 'exportJson')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
