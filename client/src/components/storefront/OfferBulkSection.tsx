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
        <div className="space-y-7">
          {offerGroups.map(({ offer, products: offerProducts }) => (
            <div key={offer.id} data-testid={`bulk-offer-${offer.id}`}>
              <h3 className="mb-3 text-base font-bold text-foreground sm:text-lg">{offer.name}</h3>
              <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                {offerProducts.map(({ product, entry }, index) => (
                  <ProductCard
                    key={`${offer.id}:${entry.productId}:${index}`}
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
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
