import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useHub } from "@/context/HubContext";
import { useCityArea } from "@/context/CityAreaContext";
import { useCustomer } from "@/context/CustomerContext";
import { findCityAreaOption } from "@shared/cityAreaPricing";
import { SearchableCityAreaSelect } from "@/components/storefront/SearchableCityAreaSelect";

export function LocationPicker() {
  const {
    selectedSuperHub,
    selectedSubHub,
    isHubReady,
    isPickerOpen,
    isPickerRequired,
    setHub,
    skipPicker,
  } = useHub();
  const { customer, isLoading: isCustomerLoading } = useCustomer();
  const {
    cityAreas,
    selectedCityArea,
    setSelectedCityArea,
    isCityAreasLoading,
    cityAreasError,
    reloadCityAreas,
  } = useCityArea();
  const [locationName, setLocationName] = useState("");
  const savedLocationHandledRef = useRef(false);
  const hasUserChangedLocationRef = useRef(false);
  const savedAddressArea = useMemo(
    () => {
      for (const address of customer?.addresses ?? []) {
        for (const name of [address.cityArea, address.area, address.city]) {
          const option = findCityAreaOption(cityAreas, name);
          if (option) return option;
        }
      }
      return null;
    },
    [customer?.addresses, cityAreas],
  );
  const isCheckingSavedLocation =
    isPickerOpen &&
    isPickerRequired &&
    (isCustomerLoading ||
      (isHubReady && isCityAreasLoading) ||
      (!cityAreasError &&
        Boolean(savedAddressArea && selectedSuperHub && selectedSubHub)));

  useEffect(() => {
    if (!isPickerOpen) {
      hasUserChangedLocationRef.current = false;
      return;
    }
    if (hasUserChangedLocationRef.current) return;
    const storedName =
      selectedCityArea?.name ??
      (selectedSubHub
        ? localStorage.getItem(`freshstock_city_area:${selectedSubHub.id}`)
        : null);
    setLocationName(findCityAreaOption(cityAreas, storedName)?.name ?? "");
  }, [isPickerOpen, selectedCityArea?.name, selectedSubHub?.id, cityAreas]);

  useEffect(() => {
    if (!isPickerOpen || !isPickerRequired || savedLocationHandledRef.current) return;
    if (isCustomerLoading || !isHubReady || isCityAreasLoading) return;

    if (!cityAreasError && savedAddressArea && selectedSuperHub && selectedSubHub) {
      savedLocationHandledRef.current = true;
      setSelectedCityArea(savedAddressArea.name);
      setHub(selectedSuperHub, selectedSubHub);
    }
  }, [
    isPickerOpen,
    isPickerRequired,
    isCustomerLoading,
    isHubReady,
    isCityAreasLoading,
    cityAreasError,
    savedAddressArea,
    selectedSuperHub,
    selectedSubHub,
    setSelectedCityArea,
    setHub,
  ]);

  useEffect(() => {
    if (!isPickerOpen) return;
    const scrollY = window.scrollY;
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    return () => {
      const savedTop = document.body.style.top;
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.top = "";
      document.body.style.width = "";
      if (savedTop) window.scrollTo(0, -parseInt(savedTop, 10));
    };
  }, [isPickerOpen]);

  if (!isPickerOpen) return null;

  if (isCheckingSavedLocation && isPickerRequired) {
    return (
      <div
        className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-[#1B324D] shadow-2xl">
          <Loader2 className="h-5 w-5 animate-spin text-[#1B324D]" />
          Checking your saved delivery location…
        </div>
      </div>
    );
  }

  const canContinue =
    Boolean(findCityAreaOption(cityAreas, locationName)) &&
    Boolean(selectedSuperHub && selectedSubHub && isHubReady);

  const handleLocationChange = (value: string) => {
    const option = findCityAreaOption(cityAreas, value);
    if (!option) return;
    hasUserChangedLocationRef.current = true;
    setLocationName(option.name);
    setSelectedCityArea(option.name);
  };

  const handleContinue = () => {
    const option = findCityAreaOption(cityAreas, locationName);
    if (!option || !selectedSuperHub || !selectedSubHub || !isHubReady) return;
    setSelectedCityArea(option.name);
    setHub(selectedSuperHub, selectedSubHub);
  };

  const handleClose = () => skipPicker();

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center px-4"
      style={{ fontFamily: "'DM Sans', sans-serif" }}
    >
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={isPickerRequired ? undefined : handleClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-picker-title"
        className="relative w-full max-w-[970px] overflow-visible rounded-xl border border-slate-200 bg-white p-4 shadow-2xl sm:p-6"
      >
        {!isPickerRequired && (
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close location picker"
            className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full text-[#1B324D] transition-colors hover:bg-slate-100"
            data-testid="button-close-location"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="mb-5 pr-8 text-left">
          <h2 id="location-picker-title" className="mb-1 font-display text-xl font-bold tracking-[-0.03em] text-[#1B324D] sm:text-2xl">
            Check Delivery Availability
          </h2>
          <p className="text-sm leading-relaxed text-[#1B324D]/75">
            Choose your delivery area to see local availability and prices.
          </p>
        </div>

        <div className="mb-4 space-y-2">
          <label htmlFor="initial-location-select" className="text-sm font-semibold text-[#1B324D]">
            Delivery area *
          </label>
          {!isHubReady || isCityAreasLoading ? (
            <div className="flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 text-sm text-[#1B324D]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1B324D]" />
              Loading available locations…
            </div>
          ) : cityAreasError ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-xs text-red-700">{cityAreasError}</p>
              <button
                type="button"
                onClick={reloadCityAreas}
                className="shrink-0 text-xs font-semibold text-primary underline"
              >
                Retry
              </button>
            </div>
          ) : cityAreas.length === 0 ? (
            <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              No active locations are available right now.
            </p>
          ) : (
            <SearchableCityAreaSelect
              id="initial-location-select"
              value={locationName}
              options={cityAreas}
              onValueChange={handleLocationChange}
              placeholder="Choose your delivery area"
              searchPlaceholder="Search locations..."
              className="h-12 rounded-lg border-slate-200 text-base font-medium text-[#1B324D] hover:bg-slate-50 focus-visible:ring-[#1B324D]"
              popoverClassName="!z-[400]"
              testId="select-initial-location"
            />
          )}
        </div>

        <div className="flex gap-2">
          {!isPickerRequired && (
            <button
              type="button"
              onClick={handleClose}
              className="flex h-10 flex-1 items-center justify-center rounded-md border border-[#1B324D] bg-white px-4 text-sm font-semibold text-[#1B324D] transition-colors hover:bg-slate-50"
              data-testid="button-skip-location"
            >
              Skip
            </button>
          )}
          <button
            type="button"
            onClick={handleContinue}
            disabled={!canContinue}
            className="flex h-10 flex-1 items-center justify-center rounded-md bg-[#1B324D] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#14263B] disabled:cursor-not-allowed disabled:opacity-100"
            data-testid="button-confirm-location"
          >
            Check
          </button>
        </div>
      </section>
    </div>
  );
}
