import { ProductCard } from "@/components/storefront/ProductCard";
import type { Product, Section } from "@shared/schema";
import { isNormalStorefrontProduct } from "@shared/productVisibility";
import { isStorefrontProductVisible } from "@/lib/storefrontProductVisibility";

export function OfferBulkSection({
  section,
  products,
}: {
  section: Section;
  products: Product[];
}) {
  const productsById = new Map(products.map((product) => [String(product.id), product]));
  const offerProducts = (section.offerItems ?? []).flatMap((entry) => {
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

    const effectivePrice = entry.isFree
      ? 0
      : entry.priceOverride ?? product.price;
    const applyVariantPrice = (variant: NonNullable<Product["weightVariants"]>[number]) => ({
      ...variant,
      price: entry.isFree ? 0 : entry.priceOverride ?? variant.price,
    });

    const offerProduct: Product = {
      ...product,
      price: effectivePrice,
      originalPrice: null,
      weightVariants: product.weightVariants?.map(applyVariantPrice),
      preorderWeightVariants: product.preorderWeightVariants?.map(applyVariantPrice),
    };
    return [{
      product: offerProduct,
      offerBulk: {
        sectionId: section.id,
        sectionTitle: section.title,
        entry,
      },
    }];
  });

  return (
    <section className="home-content-section mb-7" data-testid={`section-offer-bulk-${section.id}`}>
      <div className="mb-4 sm:mb-5">
        <h2 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          {section.title}
        </h2>
      </div>
      {offerProducts.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No Offer|Bulk products are available right now.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
          {offerProducts.map(({ product, offerBulk }) => (
            <ProductCard
              key={`${section.id}:${offerBulk.entry.productId}`}
              product={product}
              offerBulk={offerBulk}
              brandText
            />
          ))}
        </div>
      )}
    </section>
  );
}
