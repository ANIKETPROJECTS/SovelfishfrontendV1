import { ProductCard } from "@/components/storefront/ProductCard";
import { Button } from "@/components/ui/button";
import type { BulkOffer, Product, Section } from "@shared/schema";
import { isNormalStorefrontProduct } from "@shared/productVisibility";
import { isStorefrontProductVisible } from "@/lib/storefrontProductVisibility";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import noImageImg from "@/assets/coming-soon.png";
import { useLocation } from "wouter";

type OfferProduct = {
  product: Product;
  entry: BulkOffer["items"][number];
};

function getOfferProductPrice({ product, entry }: OfferProduct): number {
  if (entry.isFree) return 0;
  const basePrice = entry.priceOverride ?? product.price ?? product.weightVariants?.[0]?.price ?? 0;
  const optionPrices = entry.weightOptions?.map((option) =>
    option.priceOverride ?? entry.priceOverride ?? product.weightVariants?.[0]?.price ?? product.price ?? 0,
  ) ?? [];
  return optionPrices.length ? Math.min(...optionPrices) : basePrice;
}

function MultiProductOfferCard({ offer, products }: { offer: BulkOffer; products: OfferProduct[] }) {
  const [, setLocation] = useLocation();
  const images = products
    .map(({ product }) => resolveProductImageUrl(product.imageUrl) || noImageImg)
    .slice(0, 4);
  const firstPaidProduct = products.find(({ entry }) => !entry.isFree) ?? products[0];
  const destination = `/product/${firstPaidProduct.product.id}?offerId=${encodeURIComponent(offer.id)}`;
  const paidPrices = products
    .filter(({ entry }) => !entry.isFree)
    .map(getOfferProductPrice);
  const lowestPrice = paidPrices.length ? Math.min(...paidPrices) : null;
  return (
    <article className="group relative flex h-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-200 hover:shadow-md">
      <button
        type="button"
        className="relative block w-full text-left"
        onClick={() => setLocation(destination)}
        aria-label={`View ${offer.name} bulk offer`}
      >
        <div className="relative aspect-[4/5] w-full overflow-hidden bg-slate-100">
          <div className="absolute inset-0 flex">
            {images.map((image, index) => (
              <div
                key={`${image}-${index}`}
                className="h-full min-w-0 flex-1 overflow-hidden border-r border-white/50 last:border-r-0"
              >
                <img
                  src={image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
              </div>
            ))}
          </div>
          <div className="absolute left-0 top-0 z-10 rounded-tl-2xl bg-white py-2 pl-3 pr-5 text-[#1B324D] shadow-md">
            <div className="text-[11px] font-bold uppercase leading-tight tracking-wide">Bulk</div>
            <div className="text-[11px] font-bold uppercase leading-tight tracking-wide">Offer</div>
          </div>
        </div>
      </button>

      <div className="flex flex-1 flex-col bg-white px-3 pb-3 pt-2.5 sm:px-3.5">
        <button
          type="button"
          onClick={() => setLocation(destination)}
          className="mb-1 line-clamp-2 text-left font-sans text-sm font-semibold leading-snug text-foreground hover:text-primary sm:text-base"
        >
          {offer.name}
        </button>
        <p className="mb-2 line-clamp-2 text-xs leading-snug text-muted-foreground sm:text-sm">
          {products.length} products included
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="text-base font-bold text-foreground sm:text-lg">
            {lowestPrice === null ? "Free" : `From ₹${lowestPrice}`}
          </span>
          <Button
            type="button"
            onClick={() => setLocation(destination)}
            className="h-9 min-w-[68px] rounded-full px-3 text-sm font-bold"
          >
            View
          </Button>
        </div>
      </div>
    </article>
  );
}

export function OfferBulkSection({
  section,
  offers,
  offersLoading,
  offersError,
  products,
}: {
  section: Section;
  offers: BulkOffer[];
  offersLoading: boolean;
  offersError: boolean;
  products: Product[];
}) {
  const productsById = new Map(products.map((product) => [String(product.id), product]));
  const offerGroups = offers
    .filter((offer) => offer.isActive && String(offer.sectionId) === String(section.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((offer) => ({
      offer,
      products: offer.items.flatMap((entry): OfferProduct[] => {
        const product = productsById.get(String(entry.productId));
        if (
          !product ||
          product.isArchived ||
          product.batchExpired ||
          !isNormalStorefrontProduct(product) ||
          !isStorefrontProductVisible(product)
        ) {
          return [];
        }

        const applyVariantPrice = (variant: NonNullable<Product["weightVariants"]>[number]) => ({
          ...variant,
          price: entry.isFree ? 0 : entry.priceOverride ?? variant.price,
        });
        const offerProduct: Product = {
          ...product,
          price: entry.isFree ? 0 : entry.priceOverride ?? product.price,
          originalPrice: null,
          weightVariants: product.weightVariants?.map(applyVariantPrice),
          preorderWeightVariants: product.preorderWeightVariants?.map(applyVariantPrice),
        };
        return [{ product: offerProduct, entry }];
      }),
    }))
    .filter(({ products: offerProducts }) => offerProducts.length > 0);

  return (
    <section className="home-content-section mb-7" data-testid={`section-offer-bulk-${section.id}`}>
      <div className="mb-4 sm:mb-5">
        <h2 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          {section.title}
        </h2>
      </div>
      {offersLoading ? (
        <p className="py-4 text-sm text-muted-foreground" role="status">Loading bulk offers…</p>
      ) : offersError ? (
        <p className="py-4 text-sm text-destructive" role="alert">Bulk offers could not be loaded. Refresh and try again.</p>
      ) : offerGroups.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No bulk offers are available right now.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
          {offerGroups.map(({ offer, products: offerProducts }) => (
            <div key={offer.id} data-testid={`bulk-offer-${offer.id}`} className="min-w-0">
              {offerProducts.length === 1 ? (
                <ProductCard
                  product={offerProducts[0].product}
                  offerBulk={{
                    offerId: offer.id,
                    offerName: offer.name,
                    sectionId: section.id,
                    sectionTitle: section.title,
                    entry: offerProducts[0].entry,
                  }}
                  brandText
                />
              ) : (
                <MultiProductOfferCard offer={offer} products={offerProducts} />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
