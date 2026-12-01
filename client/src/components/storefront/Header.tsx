import { useState, useRef, useCallback, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useCart } from "@/context/CartContext";
import { useCustomer } from "@/context/CustomerContext";
import { useHub } from "@/context/HubContext";
import { Button } from "@/components/ui/button";
import { MicOff, ShoppingCart } from "lucide-react";
import { CategoryMenuDropdown } from "@/components/storefront/CategoryMenu";
import { OtpModal } from "@/components/storefront/OtpModal";
import { LocationPicker } from "@/components/storefront/LocationPicker";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "@shared/temporaryGuestCheckout";

import { FreshStockXchangeLogo } from "@/components/storefront/FreshStockXchangeLogo";
import searchImg from "@assets/search-interface-symbol_1774706690468.png";
import micImg from "@assets/mic_1778182669857.png";
import homeNavIcon from "@assets/home_1796104349171.png";
import categoriesNavIcon from "@assets/category_(1)_1796104377292.png";
import ordersNavIcon from "@assets/order_1796104417787.png";
import accountNavIcon from "@assets/user_(3)_1796105716151.png";

const cartImg = "/icons/cart.png";
const locationImg = "/icons/location.png";

function NavigationIcon({ src, className = "h-5 w-5" }: { src: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{
        maskImage: `url("${src}")`,
        WebkitMaskImage: `url("${src}")`,
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
        maskSize: "contain",
        WebkitMaskSize: "contain",
      }}
    />
  );
}

export function Header({
  onSearch,
  onSearchSubmit,
  collapsibleMobileSearch,
  hideMobileSearch,
  compactMobileHeader,
  onLogoClick,
  initialSearchValue,
}: {
  onSearch?: (query: string) => void;
  onSearchSubmit?: (query: string) => void;
  collapsibleMobileSearch?: boolean;
  hideMobileSearch?: boolean;
  compactMobileHeader?: boolean;
  onLogoClick?: () => void;
  initialSearchValue?: string;
}) {
  const { totalItems, isCartOpen, setIsCartOpen } = useCart();
  const { customer } = useCustomer();
  const { selectedSubHub, selectedSuperHub, openPicker } = useHub();
  const [currentPath, navigate] = useLocation();
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(initialSearchValue ?? "");
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const recognitionRef = useRef<any>(null);
  const showSearchUI = !!(onSearch || onSearchSubmit);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit?.(searchValue.trim());
  };
  const handleChange = (val: string) => {
    setSearchValue(val);
    onSearch?.(val);
  };

  const startVoiceSearch = useCallback(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Voice search is not supported in your browser. Please try Chrome or Edge.");
      return;
    }
    if (isListening) {
      recognitionRef.current?.stop();
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setSearchValue(transcript);
      onSearch?.(transcript);
    };
    recognition.start();
  }, [isListening, onSearch]);

  const locationLabel = selectedSubHub
    ? selectedSubHub.name
    : selectedSuperHub
    ? selectedSuperHub.name
    : "Select Area";
  const showMobileAccount = !TEMPORARY_GUEST_CHECKOUT_ENABLED || !!customer;
  const mobileNavColumns = customer ? "grid-cols-5" : showMobileAccount ? "grid-cols-4" : "grid-cols-3";

  useEffect(() => {
    document.body.classList.add("fsx-fresh-theme");
    return () => document.body.classList.remove("fsx-fresh-theme");
  }, []);

  const handleProfileClick = () => {
    if (customer) {
      navigate("/profile");
    } else if (TEMPORARY_GUEST_CHECKOUT_ENABLED) {
      navigate("/profile");
    } else {
      setOtpModalOpen(true);
    }
  };

  return (
    <>
    <header className="footer-wood-bg sticky top-0 z-50 border-b border-slate-200 text-foreground shadow-sm">
      <div className="hidden border-b border-slate-100 bg-white md:block">
        <nav aria-label="Main navigation" className="mx-auto flex h-9 max-w-7xl items-center justify-center gap-5 overflow-x-auto px-4 text-xs font-semibold text-slate-600 sm:h-10 sm:gap-8 sm:text-sm">
          <Link
            href="/"
            aria-current={currentPath === "/" ? "page" : undefined}
            className={`shrink-0 border-b-2 py-2 transition-colors ${currentPath === "/" ? "border-[#69D84F] text-[#2D6A42]" : "border-transparent hover:text-foreground"}`}
          >
            <span className="inline-flex items-center gap-1.5">
              <NavigationIcon src={homeNavIcon} className="h-4 w-4" />
              Home
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setCategoryMenuOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={categoryMenuOpen}
            aria-controls="category-menu-panel"
            className={`shrink-0 border-b-2 py-2 transition-colors ${categoryMenuOpen || currentPath.startsWith("/category/") ? "border-[#69D84F] text-[#2D6A42]" : "border-transparent hover:text-foreground"}`}
            data-testid="button-categories"
          >
            <span className="inline-flex items-center gap-1.5">
              <NavigationIcon src={categoriesNavIcon} className="h-4 w-4" />
              Categories
            </span>
          </button>
          {customer && (
            <>
              <Link
                href="/profile?tab=orders"
                className={`shrink-0 border-b-2 py-2 transition-colors ${currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") === "orders" ? "border-[#69D84F] text-[#2D6A42]" : "border-transparent hover:text-foreground"}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <NavigationIcon src={ordersNavIcon} className="h-4 w-4" />
                  Orders
                </span>
              </Link>
              <Link
                href="/profile"
                className={`shrink-0 border-b-2 py-2 transition-colors ${currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") !== "orders" ? "border-[#69D84F] text-[#2D6A42]" : "border-transparent hover:text-foreground"}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <NavigationIcon src={accountNavIcon} className="h-4 w-4" />
                  Account
                </span>
              </Link>
            </>
          )}
        </nav>
      </div>
      <div className={`max-w-7xl mx-auto ${compactMobileHeader ? "px-2 sm:px-6" : "px-4 max-[380px]:px-2 sm:px-6"} lg:px-8 h-14 sm:h-[72px] flex items-center justify-between ${compactMobileHeader ? "gap-1 max-[380px]:gap-0.5" : "gap-2 max-[380px]:gap-1"}`}>
        {/* Left: Logo */}
        <div className="flex items-center shrink-0">
          {onLogoClick ? (
            <button onClick={onLogoClick} className="flex items-center gap-1.5 max-[380px]:gap-1 group focus:outline-none">
              <span className={`flex shrink-0 items-center justify-center rounded-full bg-white ${compactMobileHeader ? "h-9 w-9 sm:h-12 sm:w-12" : "h-10 w-10 sm:h-12 sm:w-12 max-[380px]:h-9 max-[380px]:w-9"}`}>
                <FreshStockXchangeLogo className="h-full w-full scale-[1.18]" />
              </span>
              <span className={`whitespace-nowrap font-display font-bold leading-none text-foreground ${compactMobileHeader ? "text-[15px] tracking-tight sm:text-xl md:text-2xl" : "text-base tracking-tight sm:text-xl md:text-2xl max-[380px]:text-[14px]"}`}>
                Fresh Stock Xchange
              </span>
            </button>
          ) : (
            <Link href="/" className="flex items-center gap-1.5 max-[380px]:gap-1 group">
              <span className={`flex shrink-0 items-center justify-center rounded-full bg-white ${compactMobileHeader ? "h-9 w-9 sm:h-12 sm:w-12" : "h-10 w-10 sm:h-12 sm:w-12 max-[380px]:h-9 max-[380px]:w-9"}`}>
                <FreshStockXchangeLogo className="h-full w-full scale-[1.18]" />
              </span>
              <span className={`whitespace-nowrap font-display font-bold leading-none text-foreground ${compactMobileHeader ? "text-[15px] tracking-tight sm:text-xl md:text-2xl" : "text-base tracking-tight sm:text-xl md:text-2xl max-[380px]:text-[14px]"}`}>
                Fresh Stock Xchange
              </span>
            </Link>
          )}
        </div>

        {/* Center: Search bar — desktop only */}
        {showSearchUI && (
          <form onSubmit={handleSubmit} className="flex-1 max-w-md relative hidden sm:block">
            <img src={searchImg} alt="Search" className="header-theme-icon header-search-icon absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 object-contain z-10 opacity-70" />
            <input
              type="search"
              value={searchValue}
              placeholder="Search fresh seafood & more"
              autoFocus={!!initialSearchValue}
              onChange={(e) => handleChange(e.target.value)}
              className="w-full pl-11 pr-11 h-10 rounded-full bg-slate-100 border border-slate-200 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 text-sm text-foreground placeholder:text-slate-500 transition-colors"
              data-testid="input-search-desktop"
            />
            <button
              type="button"
              onClick={startVoiceSearch}
               className={`absolute right-3 top-1/2 -translate-y-1/2 z-10 p-1 rounded-full transition-colors ${isListening ? "animate-pulse text-primary" : "text-slate-500 hover:text-foreground"}`}
              aria-label={isListening ? "Stop voice search" : "Start voice search"}
              data-testid="button-voice-search-desktop"
            >
              {isListening
                 ? <MicOff className="w-5 h-5 text-primary" />
                 : <img src={micImg} alt="Voice search" className="header-theme-icon header-search-icon w-5 h-5 object-contain opacity-70" />
              }
            </button>
          </form>
        )}

        {/* Right: Icons */}
        <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
          {/* Mobile-only search icon — toggles the search bar below */}
          {showSearchUI && collapsibleMobileSearch && !hideMobileSearch && (
            <Button
              variant="ghost"
              size="icon"
              className={`sm:hidden text-foreground hover:bg-slate-100 rounded-full h-10 w-10 sm:h-11 sm:w-11 max-[380px]:h-9 max-[380px]:w-9 transition-colors ${mobileSearchOpen ? "bg-slate-100" : ""}`}
              onClick={() => setMobileSearchOpen(v => !v)}
              aria-label={mobileSearchOpen ? "Close search" : "Open search"}
              data-testid="button-toggle-mobile-search"
            >
              <img src={searchImg} alt="Search" className="header-theme-icon h-5 w-5 sm:h-6 sm:w-6 max-[380px]:h-5 max-[380px]:w-5 object-contain opacity-80" />
            </Button>
          )}

          {(!TEMPORARY_GUEST_CHECKOUT_ENABLED || customer) && (
            <Button
              variant="ghost"
              size="icon"
              className={`hidden sm:flex text-foreground hover:bg-slate-100 rounded-full relative ${compactMobileHeader ? "h-9 w-9 sm:h-11 sm:w-11" : "h-10 w-10 sm:h-11 sm:w-11 max-[380px]:h-9 max-[380px]:w-9"}`}
              onClick={handleProfileClick}
              aria-label={customer ? "My Profile" : "Login"}
              data-testid="button-profile"
            >
              <img src={accountNavIcon} alt="Profile" className={`header-theme-icon object-contain ${compactMobileHeader ? "h-5 w-5 sm:h-6 sm:w-6" : "h-5 w-5 sm:h-6 sm:w-6 max-[380px]:h-5 max-[380px]:w-5"}`} />
            </Button>
          )}

          <Button
            onClick={() => setIsCartOpen(true)}
            variant="ghost"
            size="icon"
            className={`relative text-foreground hover:bg-slate-100 rounded-full ${compactMobileHeader ? "h-9 w-9 sm:h-11 sm:w-11" : "h-10 w-10 sm:h-11 sm:w-11 max-[380px]:h-9 max-[380px]:w-9"}`}
            data-testid="button-cart"
          >
              <img src={cartImg} alt="Cart" className={`header-theme-icon object-contain ${compactMobileHeader ? "h-5 w-5 sm:h-6 sm:w-6" : "h-5 w-5 sm:h-6 sm:w-6 max-[380px]:h-5 max-[380px]:w-5"}`} />
            {totalItems > 0 && (
              <span className="absolute -top-0.5 -right-0.5 h-5 w-5 border border-white bg-primary text-white text-[11px] font-bold flex items-center justify-center rounded-full animate-in zoom-in">
                {totalItems}
              </span>
            )}
          </Button>

          {/* Location */}
          <button
            onClick={openPicker}
          className={`flex items-center gap-1.5 border-l border-slate-200 text-left hover:text-[#2D6A42] transition-colors ${compactMobileHeader ? "ml-0 pl-1.5 sm:ml-0.5 sm:pl-2" : "ml-0.5 pl-2 max-[380px]:pl-1.5"}`}
            data-testid="button-location-picker"
            aria-label="Check delivery area"
          >
            <img src={locationImg} alt="" className={`header-theme-icon flex-shrink-0 object-contain opacity-80 ${compactMobileHeader ? "h-5 w-5 sm:h-6 sm:w-6" : "h-5 w-5 sm:h-6 sm:w-6 max-[380px]:h-5 max-[380px]:w-5"}`} />
            <span className="hidden max-w-32 truncate text-xs font-semibold leading-tight sm:block">
              <span className="block text-[10px] font-medium text-muted-foreground">Deliver to</span>
              {locationLabel}
            </span>
          </button>
        </div>
      </div>

      {/* Category mega-menu dropdown */}
      <CategoryMenuDropdown
        open={categoryMenuOpen}
        onClose={() => setCategoryMenuOpen(false)}
      />

      {/* Mobile pill search — below header. In collapsible mode, only visible when toggled. */}
      {showSearchUI && !hideMobileSearch && (!collapsibleMobileSearch || mobileSearchOpen) && (
        <div className="sm:hidden px-4 pb-3 pt-2 bg-transparent">
          <form onSubmit={handleSubmit} className="relative">
            <img src={searchImg} alt="Search" className="header-theme-icon header-search-icon absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 object-contain z-10 opacity-70" />
            <input
              type="search"
              autoFocus={(collapsibleMobileSearch && mobileSearchOpen) || !!initialSearchValue}
              value={searchValue}
              placeholder="Search fresh seafood & more"
              onChange={(e) => handleChange(e.target.value)}
              className="w-full pl-11 pr-11 h-10 rounded-full bg-slate-100 border border-slate-200 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 text-sm text-foreground placeholder:text-slate-500 transition-colors"
              data-testid="input-search-mobile"
            />
            <button
              type="button"
              onClick={startVoiceSearch}
              className={`absolute right-3 top-1/2 -translate-y-1/2 z-10 p-1 rounded-full transition-colors ${isListening ? "animate-pulse text-primary" : "text-slate-500 hover:text-foreground"}`}
              aria-label={isListening ? "Stop voice search" : "Start voice search"}
              data-testid="button-voice-search-mobile"
            >
              {isListening
                ? <MicOff className="w-5 h-5 text-primary" />
                : <img src={micImg} alt="Voice search" className="header-theme-icon header-search-icon w-5 h-5 object-contain opacity-70" />
              }
            </button>
          </form>
        </div>
      )}
    </header>

    {!isCartOpen && (
      <nav
        className={`storefront-mobile-nav fixed inset-x-0 bottom-0 z-[80] grid ${mobileNavColumns} border-t border-slate-200 bg-white/95 px-2 pt-1 shadow-[0_-4px_18px_rgba(15,23,42,.08)] backdrop-blur md:hidden`}
        aria-label="Mobile navigation"
      >
        <Link
          href="/"
          aria-current={currentPath === "/" ? "page" : undefined}
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${currentPath === "/" ? "text-[#2D6A42]" : "text-slate-500"}`}
          data-testid="mobile-nav-home"
        >
          <NavigationIcon src={homeNavIcon} />
          Home
        </Link>
        <button
          type="button"
          onClick={() => setCategoryMenuOpen((open) => !open)}
          aria-haspopup="dialog"
          aria-expanded={categoryMenuOpen}
          aria-controls="category-menu-panel"
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${categoryMenuOpen || currentPath.startsWith("/category/") ? "text-[#2D6A42]" : "text-slate-500"}`}
          data-testid="mobile-nav-categories"
        >
          <NavigationIcon src={categoriesNavIcon} />
          Categories
        </button>
        <button
          type="button"
          onClick={() => setIsCartOpen(true)}
          aria-label={`Open cart${totalItems ? ` with ${totalItems} items` : ""}`}
          className="relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500 transition-colors hover:text-[#2D6A42]"
          data-testid="mobile-nav-cart"
        >
          <ShoppingCart className="h-5 w-5" aria-hidden="true" />
          {totalItems > 0 && (
            <span className="absolute right-[calc(50%-17px)] top-1 h-4 min-w-4 rounded-full bg-primary px-1 text-[9px] leading-4 text-white">
              {totalItems}
            </span>
          )}
          Cart
        </button>
        {customer && (
          <Link
            href="/profile?tab=orders"
            aria-current={currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") === "orders" ? "page" : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") === "orders" ? "text-[#2D6A42]" : "text-slate-500"}`}
            data-testid="mobile-nav-orders"
          >
            <NavigationIcon src={ordersNavIcon} />
            Orders
          </Link>
        )}
        {showMobileAccount && (
          <button
            type="button"
            onClick={handleProfileClick}
            aria-current={currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") !== "orders" ? "page" : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${currentPath === "/profile" && new URLSearchParams(window.location.search).get("tab") !== "orders" ? "text-[#2D6A42]" : "text-slate-500"}`}
            data-testid="mobile-nav-account"
          >
            <NavigationIcon src={accountNavIcon} />
            Account
          </button>
        )}
      </nav>
    )}

    {!TEMPORARY_GUEST_CHECKOUT_ENABLED && (
      <OtpModal open={otpModalOpen} onClose={() => setOtpModalOpen(false)} />
    )}
    <LocationPicker />
    </>
  );
}
