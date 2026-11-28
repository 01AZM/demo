import Image from 'next/image';
import { PLACEHOLDER_HERO } from '@/lib/placeholder-images';
import { fetchPageSlots, pickSlot, resolveSlotUrl } from '@/lib/page-slots';

interface HeroSectionProps {
  /**
   * Which PageSlot to read. Defaults to `hero_main`. Multiple HERO
   * instances on the homepage can each point at a different slotKey
   * (e.g. hero_main, hero_alt_1) so they show different content.
   */
  readonly slotKey?: string;
}

export async function HeroSection({ slotKey = 'hero_main' }: HeroSectionProps = {}) {
  const slots = await fetchPageSlots('home');
  const slot = pickSlot(slots, slotKey);
  const mobileSlot = pickSlot(slots, `${slotKey}_mobile`);
  const { src, kind, poster } = resolveSlotUrl(slot, PLACEHOLDER_HERO);
  const mobileMedia = mobileSlot?.asset?.publicUrl?.trim()
    ? resolveSlotUrl(mobileSlot, src)
    : null;
  const alt = slot?.altText ?? 'Denimisia Spring 2026 Collection';

  return (
    <section
      data-slot={`home.${slotKey}`}
      className="relative flex h-screen w-full items-center justify-center overflow-hidden"
    >
      {kind === 'VIDEO' ? (
        <video
          data-slot-field="media"
          src={src}
          poster={poster ?? undefined}
          autoPlay
          muted
          loop
          playsInline
          className={
            mobileMedia
              ? 'absolute inset-0 hidden h-full w-full object-cover md:block'
              : 'absolute inset-0 h-full w-full object-cover'
          }
        />
      ) : (
        <Image
          data-slot-field="media"
          src={src}
          alt={alt}
          fill
          priority
          quality={95}
          className={mobileMedia ? 'hidden object-cover md:block' : 'object-cover'}
          sizes="100vw"
        />
      )}
      {mobileMedia &&
        (mobileMedia.kind === 'VIDEO' ? (
          <video
            data-slot={`home.${slotKey}_mobile`}
            src={mobileMedia.src}
            poster={mobileMedia.poster ?? undefined}
            autoPlay
            muted
            loop
            playsInline
            className="absolute inset-0 h-full w-full object-cover md:hidden"
          />
        ) : (
          <Image
            data-slot={`home.${slotKey}_mobile`}
            src={mobileMedia.src}
            alt={mobileSlot?.altText ?? alt}
            fill
            priority
            quality={95}
            className="object-cover md:hidden"
            sizes="100vw"
          />
        ))}
      {/* Subtle top vignette for navbar visibility without darkening hero artwork */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/35 to-transparent" />
    </section>
  );
}
