import { Switch, Route, Redirect, useLocation, useSearch } from "wouter";
import { useEffect, useRef, type ReactNode } from "react";
import { captureAttribution, trackMeta } from "@/lib/metaTracking";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CartProvider } from "@/context/CartContext";
import { CustomerProvider } from "@/context/CustomerContext";
import { HubProvider } from "@/context/HubContext";
import { CityAreaProvider } from "@/context/CityAreaContext";
import NotFound from "@/pages/not-found";
import Home from "@/pages/storefront/Home";
import ProductDetail from "@/pages/storefront/ProductDetail";
import CategoryPage from "@/pages/storefront/CategoryPage";
import PreorderPage from "@/pages/storefront/PreorderPage";
import RecipeDetail from "@/pages/storefront/RecipeDetail";
import Profile from "@/pages/storefront/Profile";
import ComboDetail from "@/pages/storefront/ComboDetail";
import CombosPage from "@/pages/storefront/CombosPage";
import AddAddress from "@/pages/storefront/AddAddress";
import QuickOrder from "@/pages/storefront/QuickOrder";
import { PolicyPage } from "@/pages/storefront/PolicyPage";
import Login from "@/pages/admin/Login";
import Dashboard from "@/pages/admin/Dashboard";
import Products from "@/pages/admin/Products";
import Orders from "@/pages/admin/Orders";
import SectionsAdmin from "@/pages/admin/Sections";
import AdminLayout from "@/components/admin/AdminLayout";
import { TEMPORARY_GUEST_CHECKOUT_ENABLED } from "@shared/temporaryGuestCheckout";
import { useCustomer } from "@/context/CustomerContext";

function ScrollToTop() {
  const [location] = useLocation();
  const search = useSearch();
  const first = useRef(true);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    captureAttribution(search);
    trackMeta("PageView", {});
  }, [location, search]);
  return null;
}

function CustomerAccountRoute({ children }: { children: ReactNode }) {
  const { customer, isLoading } = useCustomer();
  if (!TEMPORARY_GUEST_CHECKOUT_ENABLED) return <>{children}</>;
  if (isLoading) return null;
  return customer ? <>{children}</> : <Redirect to="/" />;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route
        path="/profile"
        component={() => (
          <CustomerAccountRoute>
            <Profile />
          </CustomerAccountRoute>
        )}
      />
      <Route path="/category/:categoryName" component={CategoryPage} />
      <Route path="/preorder" component={PreorderPage} />
      <Route path="/quickorder" component={QuickOrder} />
      <Route path="/product/:id" component={ProductDetail} />
      <Route path="/recipe/product/:productId/:recipeIndex" component={RecipeDetail} />
      <Route path="/recipe/:category/:index" component={RecipeDetail} />
      <Route path="/combos" component={CombosPage} />
      <Route path="/combo/:id" component={ComboDetail} />
      <Route
        path="/add-address"
        component={() => (
          <CustomerAccountRoute>
            <AddAddress />
          </CustomerAccountRoute>
        )}
      />
      <Route path="/terms" component={() => <PolicyPage policy="terms" />} />
      <Route path="/privacy" component={() => <PolicyPage policy="privacy" />} />
      <Route path="/refund-policy" component={() => <PolicyPage policy="refund" />} />
      <Route path="/faq" component={() => <PolicyPage policy="faq" />} />
      <Route path="/admin/login" component={Login} />

      <Route path="/admin" component={() => (
        <AdminLayout><Dashboard /></AdminLayout>
      )} />

      <Route path="/admin/products" component={() => (
        <AdminLayout><Products /></AdminLayout>
      )} />

      <Route path="/admin/orders" component={() => (
        <AdminLayout><Orders /></AdminLayout>
      )} />

      <Route path="/admin/sections" component={() => (
        <AdminLayout><SectionsAdmin /></AdminLayout>
      )} />

      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <HelmetProvider>
    <QueryClientProvider client={queryClient}>
      <HubProvider>
        <CustomerProvider>
          <CityAreaProvider>
            <CartProvider>
              <TooltipProvider>
                <Toaster />
                <ScrollToTop />
                <Router />
              </TooltipProvider>
            </CartProvider>
          </CityAreaProvider>
        </CustomerProvider>
      </HubProvider>
    </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
