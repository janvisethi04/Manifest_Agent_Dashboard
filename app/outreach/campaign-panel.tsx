"use client";

import { useRef, useState, useTransition } from "react";
import { createCampaign, importLeads, sendTestNow, setCampaignStatus } from "./actions";
import { CAMPAIGN_TIMEZONES } from "./constants";

const TIMEZONE_LABELS: Record<(typeof CAMPAIGN_TIMEZONES)[number], string> = {
  "America/New_York": "US Eastern (New York)",
  "America/Los_Angeles": "US Pacific (Los Angeles)",
  "Europe/London": "UK (London)",
  "Asia/Dubai": "UAE (Dubai)",
  "Asia/Kolkata": "India (Kolkata)",
  "Australia/Sydney": "Australia (Sydney)",
  "Asia/Singapore": "Singapore",
};

type Campaign = {
  id: string;
  name: string;
  brevo_template_id: number | null;
  status: string;
  batch_size: number;
  interval_minutes: number;
  last_batch_at: string | null;
  window_start_hour: number;
  window_end_hour: number;
  timezone: string;
};

const EMAIL_HEADER_ALIASES = ["email", "email address", "e-mail", "e mail"];
const NAME_HEADER_ALIASES = ["name", "full name"];

function resolveColumn(headers: string[], aliases: string[]) {
  return headers.find((header) => aliases.includes(header.trim().toLowerCase()));
}

function nextBatchDisplay(campaign: Campaign) {
  if (campaign.status !== "active") return "Paused";
  if (!campaign.last_batch_at) return "Next tick (window permitting)";
  const next = new Date(new Date(campaign.last_batch_at).getTime() + campaign.interval_minutes * 60_000);
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: campaign.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(next);
  return `~${clock} ${campaign.timezone.split("/").pop()}`;
}

// Minimal CSV parser: comma-separated, supports double-quoted fields with embedded commas
// and "" escaping. Does not support embedded newlines inside quoted fields.
function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r\n|\n/).filter((line) => line.length > 0);
  if (!lines.length) return [];
  function splitLine(line: string): string[] {
    const fields: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (inQuotes) {
        if (char === '"' && line[i + 1] === '"') { current += '"'; i++; }
        else if (char === '"') inQuotes = false;
        else current += char;
      } else if (char === '"') inQuotes = true;
      else if (char === ",") { fields.push(current); current = ""; }
      else current += char;
    }
    fields.push(current);
    return fields;
  }
  const headers = splitLine(lines[0]).map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const values = splitLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => { row[header] = (values[index] ?? "").trim(); });
    return row;
  });
}

export default function CampaignPanel({
  campaigns,
  progress,
}: {
  campaigns: Campaign[];
  progress: Record<string, { sent: number; total: number }>;
}) {
  const [preview, setPreview] = useState<{ email: string; name?: string; csv_row_data: Record<string, string> }[]>([]);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState(campaigns[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const [testResult, setTestResult] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function runTestNow(campaignId: string) {
    setTestResult(null);
    startTransition(async () => {
      try {
        const result = await sendTestNow(campaignId);
        setTestResult(
          result.sent !== undefined
            ? `Sent ${result.sent} of ${result.claimed} claimed leads.`
            : `Skipped: ${result.skipped ?? result.error ?? "unknown reason"}.`,
        );
      } catch (err) {
        setTestResult(err instanceof Error ? err.message : "Send Test Now failed.");
      }
    });
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseCsv(text);
    const headers = Object.keys(parsed[0] ?? {});
    const emailHeader = resolveColumn(headers, EMAIL_HEADER_ALIASES);
    const nameHeader = resolveColumn(headers, NAME_HEADER_ALIASES);
    const rows = parsed
      .map((row) => ({
        email: (emailHeader ? row[emailHeader] : "") || "",
        name: (nameHeader ? row[nameHeader] : "") || undefined,
        csv_row_data: row,
      }))
      .filter((row) => row.email);
    const seen = new Set<string>();
    const deduped = rows.filter((row) => {
      const key = row.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setPreview(deduped);
    setImportResult(
      emailHeader
        ? null
        : "Could not find an email column in this CSV (expected a header like \"email\" or \"Email Address\").",
    );
  }

  function runImport() {
    if (!selectedCampaign || !preview.length) return;
    startTransition(async () => {
      const result = await importLeads(selectedCampaign, preview);
      setImportResult(`Imported ${result.imported}, skipped ${result.skipped} duplicates.`);
      setPreview([]);
      if (fileRef.current) fileRef.current.value = "";
    });
  }

  return (
    <section className="panel padded">
      <h2>Campaigns</h2>
      <form action={createCampaign} className="filters">
        <label>
          Campaign name
          <input name="name" type="text" required maxLength={200} />
        </label>
        <label>
          Brevo template ID
          <input name="templateId" type="number" required />
        </label>
        <label>
          Country / timezone
          <select name="timezone" required defaultValue="America/New_York">
            {CAMPAIGN_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>{TIMEZONE_LABELS[tz]}</option>
            ))}
          </select>
        </label>
        <label>
          Send window start (local hour, 0-23)
          <input name="windowStartHour" type="number" min={0} max={23} required defaultValue={8} />
        </label>
        <label>
          Send window end (local hour, 1-24)
          <input name="windowEndHour" type="number" min={1} max={24} required defaultValue={12} />
        </label>
        <button type="submit" className="primary">Create campaign</button>
      </form>
      {testResult && <p className="modal-sub">{testResult}</p>}

      {campaigns.length > 0 && (
        <div className="table-scroll" style={{ marginTop: "1rem" }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Batch size / interval</th>
                <th>Timezone</th>
                <th>Progress</th>
                <th>Last batch</th>
                <th>Next batch</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((campaign) => (
                <tr key={campaign.id}>
                  <td>{campaign.name}</td>
                  <td><span className={`tag ${campaign.status === "active" ? "completed" : "pending"}`}>{campaign.status}</span></td>
                  <td>{campaign.batch_size} / {campaign.interval_minutes}min</td>
                  <td>{TIMEZONE_LABELS[campaign.timezone as (typeof CAMPAIGN_TIMEZONES)[number]] ?? campaign.timezone}</td>
                  <td>Sent: {progress[campaign.id]?.sent ?? 0} / {progress[campaign.id]?.total ?? 0}</td>
                  <td>{campaign.last_batch_at ? new Date(campaign.last_batch_at).toLocaleString() : "Never"}</td>
                  <td>{nextBatchDisplay(campaign)}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary"
                      disabled={pending}
                      onClick={() => startTransition(() => setCampaignStatus(campaign.id, campaign.status === "active" ? "paused" : "active"))}
                    >
                      {campaign.status === "active" ? "Pause" : "Start"}
                    </button>
                    {campaign.status === "active" && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={pending}
                        style={{ marginLeft: "0.4rem" }}
                        onClick={() => runTestNow(campaign.id)}
                        title="Send this campaign's next pending batch immediately, ignoring the send window/interval"
                      >
                        Send Test Now
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ marginTop: "1.5rem" }}>Import leads</h2>
      <div className="filters">
        <label>
          Campaign
          <select value={selectedCampaign} onChange={(e) => setSelectedCampaign(e.target.value)}>
            <option value="">Select a campaign</option>
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
            ))}
          </select>
        </label>
        <label>
          CSV file
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleFile} />
        </label>
        <button type="button" className="primary" disabled={!preview.length || !selectedCampaign || pending} onClick={runImport}>
          Import {preview.length ? `${preview.length} leads` : ""}
        </button>
      </div>
      {preview.length > 0 && (
        <div className="table-scroll" style={{ marginTop: "0.75rem" }}>
          <p className="modal-sub">{preview.length} unique leads parsed (preview of first 10):</p>
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Name</th>
              </tr>
            </thead>
            <tbody>
              {preview.slice(0, 10).map((row) => (
                <tr key={row.email}>
                  <td>{row.email}</td>
                  <td>{row.name || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {importResult && <p className="modal-sub">{importResult}</p>}
    </section>
  );
}
