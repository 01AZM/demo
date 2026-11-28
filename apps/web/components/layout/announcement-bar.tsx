'use client';

import { useStorePolicies } from '@/lib/policies';

interface AnnouncementBarProps {
  visible: boolean;
  initialThreshold?: number;
}

export function AnnouncementBar({ visible, initialThreshold }: AnnouncementBarProps) {
  const policies = useStorePolicies();
  const threshold =
    typeof initialThreshold === 'number' && initialThreshold >= 0
      ? initialThreshold
      : policies.freeShippingThresholdBdt || 1500;
  const formattedThreshold = threshold.toLocaleString('en-US');

  const messages = [
    threshold > 0
      ? `FREE SHIPPING ON ORDERS OVER BDT ${formattedThreshold}`
      : 'FREE SHIPPING ON ALL ORDERS',
    'MADE IN BANGLADESH \u00b7 PREMIUM QUALITY',
    'LIMITED SERIES: RAW DENIM COLLECTION OUT NOW',
  ];

  return (
    <div
      className={`overflow-hidden whitespace-nowrap border-b border-white/10 bg-ink text-paper transition-all duration-300 ${
        visible ? 'h-9 py-2.5 opacity-100' : 'h-0 opacity-0 pointer-events-none'
      }`}
    >
      <div className="animate-marquee flex w-max">
        <MarqueeRow messages={messages} />
        <MarqueeRow messages={messages} />
      </div>
    </div>
  );
}

function MarqueeRow({ messages }: { messages: string[] }) {
  return (
    <div className="flex shrink-0 gap-12 px-6">
      {messages.map((msg, idx) => (
        <span
          key={`${msg}-${idx}`}
          className="text-[0.65rem] font-light uppercase tracking-[0.25em] text-paper/90"
        >
          {msg}
        </span>
      ))}
    </div>
  );
}

