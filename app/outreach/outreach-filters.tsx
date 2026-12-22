"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type CampaignOption = { id: string; name: string };

export default function OutreachFilters({
  searchQ,
  campaignFilter,
  batchDate,
  batchDay,
  batchTime,
  stage,
  campaigns,
  timeOptions,
}: {
  searchQ: string;
  campaignFilter: string;
  batchDate: string;
  batchDay: string;
  batchTime: string;
  stage: string;
  campaigns: CampaignOption[];
  timeOptions: string[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(searchQ);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setQ(searchQ);
  }, [searchQ]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function navigate(next: {
    q?: string;
    campaign?: string;
    date?: string;
    day?: string;
    time?: string;
    stage?: string;
  }) {
    const params = new URLSearchParams();
    const vals = {
      q: (next.q ?? q).trim(),
      campaign: next.campaign ?? campaignFilter,
      date: next.date ?? batchDate,
      day: next.day ?? batchDay,
      time: next.time ?? batchTime,
      stage: next.stage ?? stage,
    };
    if (vals.q) params.set("q", vals.q);
    if (vals.campaign) params.set("campaign", vals.campaign);
    if (vals.date) params.set("date", vals.date);
    if (vals.day) params.set("day", vals.day);
    if (vals.time) params.set("time", vals.time);
    if (vals.stage) params.set("stage", vals.stage);
    const qs = params.toString();
    router.replace(qs ? `/outreach?${qs}#results` : "/outreach#results", { scroll: false });
  }

  const hasFilters = Boolean(q.trim() || campaignFilter || batchDate || batchDay || batchTime || stage);

  return (
    <form
      className="filters"
      method="get"
      action="/outreach#results"
      onSubmit={(e) => {
        e.preventDefault();
        if (timerRef.current) clearTimeout(timerRef.current);
        navigate({});
      }}
    >
      <label>
        Search
        <input
          type="search"
          name="q"
          placeholder="Search email or name"
          value={q}
          onChange={(e) => {
            const val = e.target.value;
            setQ(val);
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => navigate({ q: val }), 220);
          }}
        />
      </label>
      <label>
        Country / Campaign
        <select
          name="campaign"
          value={campaignFilter}
          onChange={(e) => navigate({ campaign: e.target.value })}
        >
          <option value="">Any</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Date
        <input
          type="date"
          name="date"
          value={batchDate}
          onChange={(e) => navigate({ date: e.target.value })}
        />
      </label>
      <label>
        Day
        <select
          name="day"
          value={batchDay}
          onChange={(e) => navigate({ day: e.target.value })}
        >
          <option value="">Any</option>
          {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </label>
      <label>
        Send time slot
        <select
          name="time"
          value={batchTime}
          onChange={(e) => navigate({ time: e.target.value })}
        >
          <option value="">Any</option>
          {timeOptions.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        Funnel stage
        <select
          name="stage"
          value={stage}
          onChange={(e) => navigate({ stage: e.target.value })}
        >
          <option value="">Any</option>
          <option value="sent">Sent</option>
          <option value="delivered">Delivered</option>
          <option value="opened">Opened</option>
          <option value="clicked">Clicked</option>
          <option value="visited">Page visited</option>
          <option value="submitted">Email submitted</option>
          <option value="bounced">Bounced</option>
          <option value="unsubscribed">Unsubscribed</option>
        </select>
      </label>
      <div className="filter-actions">
        <button type="submit" className="primary">Filter</button>
        {hasFilters && (
          <Link className="quiet-link" href="/outreach#results" scroll={false}>Clear</Link>
        )}
      </div>
    </form>
  );
}
