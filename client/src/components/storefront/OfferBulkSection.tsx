import { ProductCard } from "@/components/storefront/ProductCard";
import type { BulkOffer, Product, Section } from "@shared/schema";
import { isNormalStorefrontProduct } from "@shared/productVisibility";
import { isStorefrontProductVisible } from "@/lib/storefrontProductVisibility";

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
      products: offer.items.flatMap((entry) => {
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
        <div className="space-y-5">
          {offerGroups.map(({ offer, products: offerProducts }) => (
            <article
              key={offer.id}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              data-testid={`bulk-offer-${offer.id}`}
            >
              <header className="border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
                <h3 className="text-base font-bold text-foreground sm:text-lg">{offer.name}</h3>
                {offerProducts.some(({ entry }) => entry.isFree) && (
                  <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-sm">
                    Free items can be selected with a paid product from this offer.
                  </p>
                )}
              </header>
              <div className="divide-y divide-slate-100 px-4 sm:px-5">
                {offerProducts.map(({ product, entry }, index) => (
                  <div key={`${offer.id}:${entry.productId}:${index}`} className="py-4 first:pt-4 last:pb-4">
                    <ProductCard
                      product={product}
                      offerBulk={{
                        offerId: offer.id,
                        offerName: offer.name,
                        sectionId: section.id,
                        sectionTitle: section.title,
                        entry,
                      }}
                      brandText
                    />
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
