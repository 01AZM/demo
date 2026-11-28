import { fetchPageSlots, pickSlot, resolveSlotText } from '@/lib/page-slots';
import { NewsletterForm } from './newsletter-form';

interface NewsletterSectionProps {
  readonly slotKey?: string;
}

export async function NewsletterSection({
  slotKey = 'newsletter_section',
}: NewsletterSectionProps = {}) {
  const slots = await fetchPageSlots('home');
  const slot = pickSlot(slots, slotKey);

  const eyebrow = resolveSlotText(slot, 'Stay Connected', 'eyebrow');
  const heading = resolveSlotText(slot, 'Join The Denimisia Circle.', 'heading');
  const body = resolveSlotText(
    slot,
    'Subscribe for early access to limited edition drops, private archive sales, and editorial dispatches from our Dhaka atelier.',
    'body',
  );
  const themeTextColor = slot?.theme?.textColor;
  const themeStyle = themeTextColor ? { color: themeTextColor } : undefined;

  return (
    <section
      data-slot={`home.${slotKey}`}
      data-slot-kind="newsletter-section"
      className="relative w-full border-t border-[var(--color-outline-variant,#e8e8e8)] bg-[#fbfbfb] px-4 py-20 sm:px-6 md:px-8 md:py-28 2xl:px-12"
      style={themeStyle}
    >
      <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
        <span
          data-slot-field="eyebrow"
          className="mb-3 block text-[11px] font-semibold uppercase tracking-[0.3em] text-muted"
          style={themeStyle}
        >
          {eyebrow}
        </span>

        <h2
          data-slot-field="heading"
          className="text-3xl font-black uppercase leading-[1.05] tracking-tight text-ink sm:text-4xl md:text-5xl"
          style={themeStyle}
        >
          {heading}
        </h2>

        <p
          data-slot-field="body"
          className="mt-4 max-w-lg text-sm leading-relaxed text-muted md:text-base"
          style={themeStyle}
        >
          {body}
        </p>

        <div className="mt-8 w-full max-w-md">
          <NewsletterForm />
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-6 text-[11px] uppercase tracking-[0.15em] text-muted">
          <span className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink/40" />
            Early Drop Access
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink/40" />
            Private Archive Sales
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink/40" />
            No Spam, Ever
          </span>
        </div>
      </div>
    </section>
  );
}
