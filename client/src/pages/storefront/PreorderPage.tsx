import { CalendarDays, Fish } from "lucide-react";
import { useState } from "react";
import { useProducts } from "@/hooks/use-products";
import { Header } from "@/components/storefront/Header";
import { Footer } from "@/components/storefront/Footer";
import { CartDrawer } from "@/components/storefront/CartDrawer";
import { ProductCard } from "@/components/storefront/ProductCard";
import { Skeleton } from "@/components/ui/skeleton";

export default function PreorderPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const { data: products = [], isLoading: productsLoading, isError: productsError } = useProducts();

  const preorderProducts = products.filter((product) =>
    !product.isArchived &&
    !product.batchExpired,
  );
  const normalizedSearchQuery = searchQuery.trim().toLocaleLowerCase();
  const visiblePreorderProducts = normalizedSearchQuery
    ? preorderProducts.filter((product) =>
        product.name.toLocaleLowerCase().includes(normalizedSearchQuery) ||
        product.category.toLocaleLowerCase().includes(normalizedSearchQuery),
      )
    : preorderProducts;
  const isLoading = productsLoading;
  const isError = productsError;

  return (
    <div className="home-storefront-page flex min-h-screen flex-col font-sans">
      <Header onSearch={setSearchQuery} onSearchSubmit={setSearchQuery} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <header className="mb-8 text-center">
          <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#1B324D] text-white shadow-sm">
            <CalendarDays className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#1B324D] sm:text-4xl">
            Preorder
          </h1>
          <p className="mx-auto mt-2 flex max-w-2xl items-center justify-center gap-2 text-sm font-medium text-slate-600 sm:text-base">
            Reserve products for a future delivery date.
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
        ) : preorderProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-[#1B324D]">
            <Fish className="mx-auto mb-3 h-8 w-8" aria-hidden="true" />
            <h2 className="text-xl font-bold">No preorder items right now</h2>
            <p className="mt-2 text-sm text-slate-600">Please check back later.</p>
          </div>
        ) : visiblePreorderProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-[#1B324D]" role="status">
            <Fish className="mx-auto mb-3 h-8 w-8" aria-hidden="true" />
            <h2 className="text-xl font-bold">No preorder products found</h2>
            <p className="mt-2 text-sm text-slate-600">
              No products match “{searchQuery.trim()}”. Try another product or category.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {visiblePreorderProducts.length > 0 && (
              <section aria-labelledby="preorder-products-heading">
                <div className="mb-4 flex items-center gap-2">
                  <Fish className="h-5 w-5 text-[#1B324D]" aria-hidden="true" />
                  <h2 id="preorder-products-heading" className="text-xl font-bold text-[#1B324D] sm:text-2xl">
                    Products ({visiblePreorderProducts.length})
                  </h2>
                </div>
                <div className="grid grid-cols-2 items-start gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                  {visiblePreorderProducts.map((product) => (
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

          </div>
        )}
      </main>
      <CartDrawer />
      <Footer />
    </div>
  );
}
