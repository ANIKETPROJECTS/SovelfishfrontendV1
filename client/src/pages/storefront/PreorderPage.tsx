import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Fish, Package } from "lucide-react";
import type { Combo, Product } from "@shared/schema";
import { useProducts } from "@/hooks/use-products";
import { Header } from "@/components/storefront/Header";
import { Footer } from "@/components/storefront/Footer";
import { CartDrawer } from "@/components/storefront/CartDrawer";
import { ProductCard } from "@/components/storefront/ProductCard";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import noImageImg from "@/assets/coming-soon.png";

function PreorderComboCard({
  combo,
  productsById,
}: {
  combo: Combo;
  productsById: Map<string, Product>;
}) {
  const image = resolveProductImageUrl(combo.imageUrl) ??
    combo.includes
      .map((include) => resolveProductImageUrl(productsById.get(include.productId)?.imageUrl))
      .find(Boolean) ??
    noImageImg;

  return (
    <Link
      href={`/combo/${combo.id}?preorder=1`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
      data-testid={`link-preorder-combo-${combo.id}`}
    >
      <div className="relative aspect-square overflow-hidden bg-slate-100">
        <img
          src={image}
          alt={combo.name}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
        />
        <span className="absolute right-2 top-2 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-[#1B324D] shadow-sm">
          Preorder
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-4">
        <h3 className="line-clamp-2 text-sm font-bold leading-snug text-[#1B324D] sm:text-base">
          {combo.name}
        </h3>
        {combo.description && (
          <p className="mt-1 line-clamp-2 text-xs text-slate-600 sm:text-sm">{combo.description}</p>
        )}
        <p className="mt-2 text-xs font-medium text-slate-500">
          {combo.includes.length} included item{combo.includes.length === 1 ? "" : "s"}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="font-bold text-[#1B324D]">₹{combo.discountedPrice}</span>
          <span className="rounded-full bg-[#1B324D] px-3 py-2 text-xs font-bold text-white">
            Choose date
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function PreorderPage() {
  const [, setLocation] = useLocation();
  const { data: products = [], isLoading: productsLoading, isError: productsError } = useProducts();
  const {
    data: combos = [],
    isLoading: combosLoading,
    isError: combosError,
  } = useQuery<Combo[]>({ queryKey: ["/api/combos"] });

  const productsById = new Map(products.map((product) => [product.id, product]));
  const preorderProducts = products.filter((product) =>
    !product.isArchived &&
    !product.batchExpired,
  );
  const preorderCombos = combos.filter((combo) =>
    combo.isActive !== false &&
    combo.includes.length > 0 &&
    combo.includes.every((include) => {
      const product = productsById.get(include.productId);
      return product && !product.isArchived && !product.batchExpired;
    }),
  );
  const isLoading = productsLoading || combosLoading;
  const isError = productsError || combosError;

  return (
    <div className="home-storefront-page flex min-h-screen flex-col font-sans">
      <Header onSearchSubmit={(query) => setLocation(query ? `/?q=${encodeURIComponent(query)}` : "/")} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <header className="mb-8 text-center">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#1B324D] text-white shadow-sm">
            <CalendarDays className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#1B324D] sm:text-4xl">
            Preorder
          </h1>
          <p className="mx-auto mt-2 flex max-w-2xl items-center justify-center gap-2 text-sm font-medium text-slate-600 sm:text-base">
            Reserve products and combos for a future delivery date, even when they are currently sold out.
          </p>
        </header>

        {isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="aspect-[4/5] w-full rounded-2xl" />
            ))}
          </div>
        ) : isError ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-[#1B324D]" role="alert">
            We couldn&apos;t load preorder items. Please refresh and try again.
          </div>
        ) : preorderProducts.length === 0 && preorderCombos.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-[#1B324D]">
            <Fish className="mx-auto mb-3 h-8 w-8" aria-hidden="true" />
            <h2 className="text-xl font-bold">No preorder items right now</h2>
            <p className="mt-2 text-sm text-slate-600">Please check back later.</p>
          </div>
        ) : (
          <div className="space-y-10">
            {preorderProducts.length > 0 && (
              <section aria-labelledby="preorder-products-heading">
                <div className="mb-4 flex items-center gap-2">
                  <Fish className="h-5 w-5 text-[#1B324D]" aria-hidden="true" />
                  <h2 id="preorder-products-heading" className="text-xl font-bold text-[#1B324D] sm:text-2xl">
                    Products
                  </h2>
                </div>
                <div className="grid grid-cols-2 items-start gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                  {preorderProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      preorderContext
                      brandText
                      compactBrandCard
                    />
                  ))}
                </div>
              </section>
            )}

            {preorderCombos.length > 0 && (
              <section aria-labelledby="preorder-combos-heading">
                <div className="mb-4 flex items-center gap-2">
                  <Package className="h-5 w-5 text-[#1B324D]" aria-hidden="true" />
                  <h2 id="preorder-combos-heading" className="text-xl font-bold text-[#1B324D] sm:text-2xl">
                    Combos
                  </h2>
                </div>
                <div className="grid grid-cols-2 items-stretch gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                  {preorderCombos.map((combo) => (
                    <PreorderComboCard
                      key={combo.id}
                      combo={combo}
                      productsById={productsById}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
      <CartDrawer />
      <Footer />
    </div>
  );
}
