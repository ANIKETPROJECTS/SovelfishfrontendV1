import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Header } from "@/components/storefront/Header";
import { ProductCard } from "@/components/storefront/ProductCard";
import { OfferBulkSection } from "@/components/storefront/OfferBulkSection";
import { CartDrawer } from "@/components/storefront/CartDrawer";
import { Footer } from "@/components/storefront/Footer";
import { useProducts } from "@/hooks/use-products";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useCart } from "@/context/CartContext";
import { useLocation } from "wouter";
import { ChevronLeft, Plus, Minus, Fish } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { Category, Section, Combo } from "@shared/schema";
import noImageImg from "@/assets/coming-soon.png";
import { SeoHead } from "@/components/SeoHead";
import { isNormalStorefrontProduct, isPreorderStorefrontProduct } from "@shared/productVisibility";
import { isStorefrontProductVisible } from "@/lib/storefrontProductVisibility";
import { DemoCatalogPreview } from "@/components/storefront/DemoCatalogPreview";
import { FreshCatchReels } from "@/components/storefront/FreshCatchReels";
import { WhatsAppFloatingButton } from "@/components/storefront/WhatsAppFloatingButton";
import { resolveProductImageUrl } from "@/lib/productImageUrl";
import { sortAvailableProductsFirst } from "@/lib/sortAvailableProductsFirst";

function getFallbackImage(_category: string): string {
  return noImageImg;
}

function ComboImages({ images, imageUrl }: { images: string[]; imageUrl?: string | null }) {
  const resolvedImageUrl = resolveProductImageUrl(imageUrl);
  if (resolvedImageUrl) {
    return (
      <div className="relative w-full h-full overflow-hidden">
        <img src={resolvedImageUrl} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
      </div>
    );
  }
  const resolvedImages = images
    .map(resolveProductImageUrl)
    .filter((image): image is string => Boolean(image));
  const n = resolvedImages.length;
  const slotPct = 100 / n;
  const widthPct = n === 1 ? 100 : slotPct + slotPct * 0.45;

  return (
    <div className="relative w-full h-full overflow-hidden">
      {resolvedImages.map((img, i) => (
        <div
          key={i}
          className="absolute top-0 bottom-0"
          style={{
            left: `${i * slotPct}%`,
            width: `${widthPct}%`,
            zIndex: i,
          }}
        >
          <img src={img} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
          {i < n - 1 && (
            <div className="absolute top-0 right-0 bottom-0 w-4 bg-gradient-to-r from-transparent to-black/10" />
          )}
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const { data: products, isLoading, isSuccess: productsLoaded } = useProducts();
  const { data: categories = [], isSuccess: categoriesLoaded } = useQuery<Category[]>({ queryKey: ["/api/categories"] });
  const { data: sections = [], isSuccess: sectionsLoaded } = useQuery<Section[]>({ queryKey: ["/api/sections"] });
  const { data: combos = [], isSuccess: combosLoaded } = useQuery<Combo[]>({ queryKey: ["/api/combos"] });
  const { addToCart, removeFromCart, updateQuantity, items: cartItems, computeMaxQty } = useCart();
  const [activeCategory, setActiveCategory] = useState("All");
  const [view, setView] = useState<"home" | "category">("home");
  const initialQ = (() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("q") ?? "";
  })();
  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [, navigate] = useLocation();
  const demoPreview =
    import.meta.env.DEV &&
    productsLoaded && products?.length === 0 &&
    categoriesLoaded && categories.length === 0 &&
    sectionsLoaded && sections.length === 0 &&
    combosLoaded && combos.length === 0;

  useEffect(() => {
    if (initialQ) setView("category");
  }, [initialQ]);


  const handleCategoryClick = (catName: string) => {
    navigate(`/category/${encodeURIComponent(catName)}`);
  };

  const filteredProducts = sortAvailableProductsFirst((products ?? []).filter((p) => {
    if (p.isArchived || p.batchExpired || !isNormalStorefrontProduct(p) || !isStorefrontProductVisible(p)) return false;
    const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         p.category.toLowerCase().includes(searchQuery.toLowerCase());
    if (activeCategory === "All") return matchesSearch;
    return p.category === activeCategory && matchesSearch;
  }));

  const productMap = Object.fromEntries((products ?? []).map(p => [p.id, p]));
  const productSectionIds = new Set(
    sections
      .filter((section) => section.type === "products")
      .map((section) => section.id),
  );
  const assignedProductIds = new Set(
    (products ?? [])
      .filter((product) => {
        const ids = Array.isArray(product.sectionId)
          ? product.sectionId
          : product.sectionId
            ? [product.sectionId]
            : [];
        return ids.some((id) => productSectionIds.has(id));
      })
      .map((product) => product.id),
  );
  const unsectionedCatalogProducts = sortAvailableProductsFirst((products ?? []).filter((product) =>
    !product.isArchived &&
    !product.batchExpired &&
    isNormalStorefrontProduct(product) &&
    isStorefrontProductVisible(product) &&
    !assignedProductIds.has(product.id),
  ));

  const filteredCombos = searchQuery
    ? combos.filter(combo =>
        combo.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (combo.description ?? "").toLowerCase().includes(searchQuery.toLowerCase())
      ).filter(combo =>
        combo.includes.every(inc => {
          const p = productMap[inc.productId];
          return !p || (
            isNormalStorefrontProduct(p) &&
            !p.batchExpired &&
            p.status !== "unavailable"
          );
        })
      )
    : [];

  const storefrontCategoryNames = Array.from(new Set([
    ...categories.filter((category) => category.isActive).map((category) => category.name),
    ...(products ?? []).map((product) => product.category).filter(Boolean),
  ]));

  const getCategoryImage = (name: string) =>
    resolveProductImageUrl(
      categories.find((category) => category.name === name)?.imageUrl ||
      products?.find((product) => product.category === name && product.imageUrl)?.imageUrl ||
      null,
    );

  const getSectionProducts = (sectionId: string) => {
    const filtered = (products ?? []).filter(p => {
      if (p.isArchived || p.batchExpired || !isNormalStorefrontProduct(p) || !isStorefrontProductVisible(p)) return false;
      if (Array.isArray(p.sectionId)) return p.sectionId.includes(sectionId);
      return p.sectionId === sectionId;
    }) || [];
    return sortAvailableProductsFirst(filtered);
  };

  const preorderProducts = sortAvailableProductsFirst((products ?? []).filter(
    (p) => !p.isArchived && !p.batchExpired && isPreorderStorefrontProduct(p) && isStorefrontProductVisible(p),
  ));

  const renderPreorderSection = (key: string, title: string) => {
    if (preorderProducts.length === 0) return null;
    return (
      <section key={key} className="home-content-section mb-7" data-testid="section-preorder">
        <div className="mb-4 sm:mb-5">
          <h2 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            {title}
          </h2>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Reserve these items for a future delivery date
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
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
    );
  };

  const handleLogoClick = () => {
    setView("home");
    setSearchQuery("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleLogoClickHome = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (view === "category") {
    const hasResults = filteredProducts.length > 0 || filteredCombos.length > 0;
    return (
      <div className="min-h-screen bg-white flex flex-col font-sans">
        <Header onSearch={(q) => { setSearchQuery(q); if (!q) setView("home"); }} onLogoClick={handleLogoClick} initialSearchValue={searchQuery} />
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" onClick={() => setView("home")} className="rounded-full">
                <ChevronLeft className="w-6 h-6" />
              </Button>
              <h2 className="text-2xl sm:text-3xl font-medium text-foreground">{activeCategory} Selection</h2>
            </div>
          </div>

          {/* Products */}
          {filteredProducts.length > 0 && (
            <div className="mb-8">
              {filteredCombos.length > 0 && (
                <h3 className="text-lg font-semibold text-foreground mb-4 uppercase tracking-wide">Products</h3>
              )}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
                {isLoading
                  ? [1,2,3,4,5,6,7,8].map(i => <Skeleton key={i} className="aspect-[3/4] rounded-3xl" />)
                  : filteredProducts.map(product => <ProductCard key={product.id} product={product} />)
                }
              </div>
            </div>
          )}

          {/* Combos */}
          {filteredCombos.length > 0 && (
            <div className="mb-8">
              {filteredProducts.length > 0 && (
                <h3 className="text-lg font-semibold text-foreground mb-4 uppercase tracking-wide">Combo Deals</h3>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                {filteredCombos.map(combo => {
                  const comboImages = combo.includes
                    .map(inc => {
                      const product = productMap[inc.productId];
                      return product?.imageUrl || (product ? getFallbackImage(product.category) : null);
                    })
                    .filter(Boolean) as string[];
                  const computedPct = combo.originalPrice > 0
                    ? Math.round(((combo.originalPrice - combo.discountedPrice) / combo.originalPrice) * 100)
                    : 0;
                  const showPct = combo.discount && combo.discount > 0 ? combo.discount : computedPct;
                  const comboCartId = -Math.abs(parseInt(combo.id.slice(-6), 16) || 9999);
                  const comboCartItem = cartItems.find(i => i.id === comboCartId);
                  const comboQty = comboCartItem?.quantity ?? 0;
                  const buildComboPayload = () => {
                    const comboCategories = combo.includes.slice(0, 3).map(inc => productMap[inc.productId]?.category ?? "Fish");
                    const qtysWithLimits = combo.includes.map(inc => productMap[inc.productId]?.availableQty).filter((q): q is number => q != null);
                    const comboAvailableQty = qtysWithLimits.length > 0 ? Math.min(...qtysWithLimits) : null;
                    return { id: comboCartId, originalId: combo.id, name: combo.name, price: combo.discountedPrice, category: "Combo", status: "available", unit: combo.weight, imageUrl: combo.imageUrl ?? null, isArchived: false, updatedAt: new Date(), limitedStockNote: null, sectionId: null, isCombo: true, comboImages, comboCategories, availableQty: comboAvailableQty, comboIncludes: combo.includes.map(inc => ({ productId: inc.productId, quantity: inc.quantity ?? 1, availableQty: productMap[inc.productId]?.availableQty ?? null })) } as any;
                  };
                  const comboMaxQty = computeMaxQty(comboCartItem ?? buildComboPayload());
                  return (
              <div key={combo.id} className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-300 cursor-pointer hover:shadow-md">
                      <Link href={`/combo/${combo.id}`}>
                        <div className="relative aspect-[10/7] w-full bg-muted/30 overflow-hidden">
                                  <ComboImages images={comboImages} imageUrl={combo.imageUrl} />
                          <div className="absolute top-0 left-0 z-10">
                        <div className="relative bg-white text-[#1B324D] pl-3 pr-5 py-2 shadow-md rounded-tl-xl">
                              <div className="text-[11px] font-bold leading-tight uppercase tracking-wide">Combo</div>
                              <div className="text-[11px] font-bold leading-tight uppercase tracking-wide">Saver</div>
                             <div className="absolute top-0 right-0 h-full w-3" style={{ background: "#fff", clipPath: "polygon(0 0, 100% 50%, 0 100%)", transform: "translateX(100%)" }} />
                            </div>
                          </div>
                        </div>
                      </Link>
                      <div className="flex-1 flex flex-col p-3">
                        <Link href={`/combo/${combo.id}`}>
                          <h3 className="font-medium text-base text-foreground leading-snug mb-1 line-clamp-2 hover:text-primary transition-colors">{combo.name}</h3>
                        </Link>
                        <p className="text-sm text-muted-foreground mb-3 line-clamp-2">{combo.description}</p>
                        <div className="flex items-center justify-between mt-auto">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-lg font-semibold text-foreground">₹{combo.discountedPrice}</span>
                            {combo.originalPrice > combo.discountedPrice && <span className="text-sm text-muted-foreground line-through">₹{combo.originalPrice}</span>}
                            {showPct > 0 && <span className="text-sm font-semibold text-green-600">{showPct}% off</span>}
                          </div>
                          {comboQty === 0 ? (
                            <Button onClick={(e) => { e.stopPropagation(); addToCart(buildComboPayload()); }} disabled={comboMaxQty <= 0} aria-label={`Buy ${combo.name}`} className="h-9 min-w-[56px] rounded-full px-3 text-sm leading-none font-semibold text-white shadow-sm flex items-center justify-center shrink-0 cursor-pointer bg-primary transition-all duration-200 hover:brightness-110 hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:shadow-sm">
                              Buy
                            </Button>
                          ) : (
                            <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-0 rounded-full bg-primary shadow-md overflow-hidden shrink-0">
                              <button onClick={(e) => { e.stopPropagation(); if (comboQty <= 1) { removeFromCart(comboCartId); } else { updateQuantity(comboCartId, comboQty - 1); } }} className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors"><Minus className="w-3 h-3" /></button>
                              <span className="text-white font-semibold text-xs min-w-[16px] text-center select-none">{comboQty}</span>
                              <button onClick={(e) => { e.stopPropagation(); addToCart(buildComboPayload()); }} disabled={comboQty >= comboMaxQty} className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors disabled:opacity-40"><Plus className="w-3 h-3" /></button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!isLoading && !hasResults && (
            <div className="py-20 text-center text-muted-foreground">No products or combos found matching your search.</div>
          )}
          {isLoading && filteredProducts.length === 0 && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
              {[1,2,3,4,5,6,7,8].map(i => <Skeleton key={i} className="aspect-[3/4] rounded-3xl" />)}
            </div>
          )}
        </main>
        <CartDrawer />
        <Footer />
      </div>
    );
  }

  return (
    <div className="home-storefront-page min-h-screen flex flex-col font-sans">
      <SeoHead
        title="Fresh Fish, Seafood, Chicken & Mutton Online in Mumbai"
        description="Order 100% fresh fish, seafood, chicken & mutton online in Mumbai. Hygienically cut, cleaned & delivered to your doorstep. 60+ varieties. Free delivery above ₹500. Order now on Fresh Stock Xchange."
        canonical="/"
      />
      <Header onSearch={demoPreview ? undefined : (q) => {
        setSearchQuery(q);
        if (q) setView("category");
      }} onLogoClick={handleLogoClickHome} initialSearchValue={searchQuery} />

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-0 sm:py-0">
        {demoPreview ? (
          <DemoCatalogPreview />
        ) : (
          <>
        <FreshCatchReels />
        <section
          className="relative left-1/2 right-1/2 -ml-[50vw] -mr-[50vw] w-screen text-white"
          style={{ backgroundColor: "#1B324D" }}
        >
          <div className="mx-auto max-w-7xl px-4 pb-6 pt-7 sm:px-6 sm:pb-8 sm:pt-9 lg:px-8">
            <div className="flex items-end justify-between gap-4">
              <h1 className="whitespace-nowrap font-display text-[clamp(0.875rem,4.6vw,1.25rem)] font-bold leading-tight tracking-tight text-white sm:whitespace-normal sm:text-3xl">
                Always freshly packed. Never frozen.
              </h1>
              <span className="hidden rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white sm:inline-flex">
                Fresh seafood, delivered
              </span>
            </div>
            <div className="mt-6 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white sm:text-base">Shop by category</h2>
            </div>
            <div className="scrollbar-hide -mx-4 mt-3 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:gap-5 sm:px-0">
              <button
                type="button"
                onClick={() => { setActiveCategory("All"); setSearchQuery(""); setView("category"); }}
                className="flex w-[84px] shrink-0 flex-col items-center gap-1.5 text-center sm:w-[100px]"
                aria-label="Browse all categories"
              >
                <span className="grid h-[72px] w-[72px] place-items-center rounded-full border-2 border-[#1B324D] bg-white text-[#1B324D] shadow-sm sm:h-[84px] sm:w-[84px]">
                  <Fish className="h-8 w-8 sm:h-9 sm:w-9" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-white">All</span>
              </button>
              {storefrontCategoryNames.map((name) => {
                const image = getCategoryImage(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => handleCategoryClick(name)}
                    className="flex w-[84px] shrink-0 flex-col items-center gap-1.5 text-center sm:w-[100px]"
                    aria-label={`Browse ${name}`}
                  >
                    <span className="grid h-[72px] w-[72px] place-items-center overflow-hidden rounded-full border border-[#1B324D]/25 bg-white shadow-sm sm:h-[84px] sm:w-[84px]">
                      {image ? (
                        <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <Fish className="h-8 w-8 text-[#1B324D] sm:h-9 sm:w-9" aria-hidden="true" />
                      )}
                    </span>
                    <span className="max-w-full truncate text-xs font-medium text-white">{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Preserve the existing preorder placement for hubs that have not
            configured a ranked preorder section yet. */}
        {!sections.some((section) => section.type === "preorder") &&
          renderPreorderSection("preorder-default", "Preorder")}

        {/* Dynamic Sections from DB — products, combos, preorder, and Offer|Bulk */}
        {sections.map((section) => {
          if (section.type === "preorder") {
            return renderPreorderSection(section.id, section.title);
          }

          if (section.type === "offer_bulk") {
            return (
              <OfferBulkSection
                key={section.id}
                section={section}
                products={products ?? []}
              />
            );
          }

          if (section.type === "combos") {
            // Filter combos: hide if any included product is unavailable due to expired batches
            const availableCombos = combos.filter(combo =>
              combo.includes.every(inc => {
                const p = productMap[inc.productId];
                return !p || (
                  isNormalStorefrontProduct(p) &&
                  !p.batchExpired &&
                  p.status !== "unavailable"
                );
              })
            );
            return (
              <section key={section.id} className="home-content-section mb-7">
                <div className="mb-4 sm:mb-5">
                  <h2 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                    {section.title}
                  </h2>
                </div>
                {availableCombos.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4">No combos available yet.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                      {availableCombos.map(combo => {
                        const comboImages = combo.includes
                          .map(inc => {
                            const product = productMap[inc.productId];
                            return product?.imageUrl || (product ? getFallbackImage(product.category) : null);
                          })
                          .filter(Boolean) as string[];
                        const computedPct = combo.originalPrice > 0
                          ? Math.round(((combo.originalPrice - combo.discountedPrice) / combo.originalPrice) * 100)
                          : 0;
                        const showPct = combo.discount && combo.discount > 0 ? combo.discount : computedPct;
                        return (
                          <div key={combo.id} className="min-w-0">
                             <div className="group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-300 hover:shadow-md">
                              <Link href={`/combo/${combo.id}`}>
                                <div className="relative aspect-[4/5] w-full overflow-hidden bg-muted/30">
                          <ComboImages images={comboImages} imageUrl={combo.imageUrl} />
                                  <div className="absolute top-0 left-0 z-10">
                                    <div className="relative bg-white text-[#7B3A14] pl-3 pr-5 py-2 shadow-md rounded-tl-xl">
                                      <div className="text-[11px] sm:text-xs font-bold leading-tight uppercase tracking-wide">Combo</div>
                                      <div className="text-[11px] sm:text-xs font-bold leading-tight uppercase tracking-wide">Saver</div>
                                      <div
                                        className="absolute top-0 right-0 h-full w-3"
                                        style={{ background: "#fff", clipPath: "polygon(0 0, 100% 50%, 0 100%)", transform: "translateX(100%)" }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              </Link>
                               <div className="flex-1 flex flex-col bg-white px-3 pt-2 pb-3 sm:px-3 sm:pt-3">
                                <Link href={`/combo/${combo.id}`}>
                                   <h3 className="font-sans text-lg font-bold leading-snug text-foreground mb-1 line-clamp-2 transition-colors hover:text-primary sm:text-xl">
                                    {combo.name}
                                  </h3>
                                </Link>
                                 <p className="mb-2 line-clamp-2 text-sm text-muted-foreground">{combo.description}</p>
                                <div className="flex items-center justify-between mt-auto pt-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                     <span className="text-xl font-bold text-foreground sm:text-2xl">₹{combo.discountedPrice}</span>
                                    {combo.originalPrice > combo.discountedPrice && (
                                       <span className="text-sm text-muted-foreground line-through">₹{combo.originalPrice}</span>
                                    )}
                                    {showPct > 0 && (
                                       <span className="text-sm font-bold text-emerald-700" data-testid={`text-combo-discount-${combo.id}`}>{showPct}% off</span>
                                    )}
                                  </div>
                                  {(() => {
                                    const comboCartId = -Math.abs(parseInt(combo.id.slice(-6), 16) || 9999);
                                    const comboCartItem = cartItems.find(i => i.id === comboCartId);
                                    const comboQty = comboCartItem?.quantity ?? 0;
                                    const buildComboPayload = () => {
                                      const comboCategories = combo.includes
                                        .slice(0, 3)
                                        .map(inc => productMap[inc.productId]?.category ?? "Fish");
                                      const qtysWithLimits = combo.includes
                                        .map(inc => productMap[inc.productId]?.availableQty)
                                        .filter((q): q is number => q != null);
                                      const comboAvailableQty = qtysWithLimits.length > 0
                                        ? Math.min(...qtysWithLimits) : null;
                                      return {
                                        id: comboCartId,
                                        originalId: combo.id,
                                        name: combo.name, price: combo.discountedPrice,
                                        category: "Combo", status: "available",
                                        unit: combo.weight, imageUrl: combo.imageUrl ?? null,
                                        isArchived: false, updatedAt: new Date(),
                                        limitedStockNote: null, sectionId: null, isCombo: true,
                                        comboImages,
                                        comboCategories,
                                        availableQty: comboAvailableQty,
                                        comboIncludes: combo.includes.map(inc => ({
                                          productId: inc.productId,
                                          quantity: inc.quantity ?? 1,
                                          availableQty: productMap[inc.productId]?.availableQty ?? null,
                                        })),
                                      } as any;
                                    };
                                    const comboMaxQty = computeMaxQty(comboCartItem ?? buildComboPayload());

                                    if (comboQty === 0) {
                                      return (
                                        <Button
                                          onClick={(e) => { e.stopPropagation(); addToCart(buildComboPayload()); }}
                                          disabled={comboMaxQty <= 0}
                                          aria-label={`Buy ${combo.name}`}
                                           className="h-10 min-w-[72px] rounded-full bg-primary px-4 text-sm font-bold leading-none text-white shadow-sm flex items-center justify-center shrink-0 cursor-pointer transition-all duration-200 hover:brightness-105 hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 disabled:hover:shadow-sm"
                                          data-testid={`button-add-combo-${combo.id}`}
                                        >
                                          Buy
                                        </Button>
                                      );
                                    }
                                    return (
                                      <div
                                        onClick={(e) => e.stopPropagation()}
                                        className="flex items-center gap-0 rounded-full bg-primary shadow-md overflow-hidden shrink-0"
                                        data-testid={`stepper-combo-${combo.id}`}
                                      >
                                        <button
                                          onClick={(e) => { e.stopPropagation(); if (comboQty <= 1) { removeFromCart(comboCartId); } else { updateQuantity(comboCartId, comboQty - 1); } }}
                                          className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors"
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>
                                        <span className="text-white font-semibold text-xs min-w-[16px] text-center select-none">
                                          {comboQty}
                                        </span>
                                        <button
                                          onClick={(e) => { e.stopPropagation(); addToCart(buildComboPayload()); }}
                                          disabled={comboQty >= comboMaxQty}
                                          className="w-7 h-7 flex items-center justify-center text-white hover:bg-white/20 transition-colors disabled:opacity-40"
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            );
          }

          // "products" type section
          const sectionProducts = getSectionProducts(section.id);
          return (
            <section key={section.id} className="home-content-section mb-7">
              <div className="flex items-center justify-between mb-3">
                <h2 className="home-section-heading text-xl sm:text-2xl font-medium text-foreground uppercase tracking-wide">
                  {section.title}
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
                {isLoading
                  ? [1, 2, 3, 4].map((i) => <Skeleton key={i} className="aspect-[3/4] rounded-3xl" />)
                  : sectionProducts.length > 0
                    ? sectionProducts.map((product) => (
                        <ProductCard key={product.id} product={product} brandText />
                      ))
                    : (
                        <p className="col-span-2 py-4 text-sm text-muted-foreground">No products in this section yet.</p>
                      )
                }
              </div>
            </section>
          );
        })}
        {unsectionedCatalogProducts.length > 0 && (
          <section className="home-content-section mb-7" data-testid="section-full-catalog">
            <div className="mb-4 sm:mb-5">
              <h2 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                Explore Fresh Catch
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
              {unsectionedCatalogProducts.map((product) => (
                <ProductCard key={product.id} product={product} brandText />
              ))}
            </div>
          </section>
        )}
          </>
        )}
      </main>

      <CartDrawer />
      <Footer />
      <WhatsAppFloatingButton />
    </div>
  );
}
