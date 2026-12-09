import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Edit2, Trash2, GripVertical, ToggleLeft, ToggleRight } from "lucide-react";
import { insertSectionSchema } from "@shared/schema";
import type { InsertSection, OfferBulkItem, Section } from "@shared/schema";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useProducts } from "@/hooks/use-products";

function useSections() {
  return useQuery<Section[]>({ queryKey: ["/api/sections"] });
}

function useCreateSection() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: (data: InsertSection) => apiRequest("POST", "/api/sections", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sections"] });
      toast({ title: "Section created" });
    },
    onError: () => toast({ title: "Failed to create section", variant: "destructive" }),
  });
}

function useUpdateSection() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<InsertSection> & { id: string }) =>
      apiRequest("PATCH", `/api/sections/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sections"] });
      toast({ title: "Section updated" });
    },
    onError: () => toast({ title: "Failed to update section", variant: "destructive" }),
  });
}

function useDeleteSection() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/sections/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sections"] });
      toast({ title: "Section deleted" });
    },
    onError: () => toast({ title: "Failed to delete section", variant: "destructive" }),
  });
}

export default function Sections() {
  const { data: sections = [], isLoading } = useSections();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const { mutate: deleteSection } = useDeleteSection();
  const { mutate: updateSection } = useUpdateSection();

  return (
    <div className="space-y-6 animate-in fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold">Sections</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage homepage sections, product groups, and preorder placement.</p>
        </div>
        <SectionDialog open={isCreateOpen} onOpenChange={setIsCreateOpen} />
      </div>

      {isLoading ? (
        <div className="text-muted-foreground py-8 text-center">Loading sections…</div>
      ) : sections.length === 0 ? (
        <div className="bg-card rounded-2xl border p-12 text-center text-muted-foreground">
          No sections yet. Add one to start organising your homepage.
        </div>
      ) : (
        <div className="space-y-3">
          {sections.map((section) => (
            <div
              key={section.id}
              className="bg-card rounded-2xl border px-5 py-4 flex items-center justify-between gap-4 shadow-sm"
            >
              <div className="flex items-center gap-3 min-w-0">
                <GripVertical className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">{section.title}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Badge variant="secondary" className="text-xs capitalize">{section.type}</Badge>
                    <span className="text-xs text-muted-foreground">Order: {section.sortOrder}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => updateSection({ id: section.id, isActive: !section.isActive })}
                  className="text-muted-foreground hover:text-foreground transition-colors"
                  title={section.isActive ? "Deactivate" : "Activate"}
                  data-testid={`toggle-section-${section.id}`}
                >
                  {section.isActive
                    ? <ToggleRight className="w-6 h-6 text-primary" />
                    : <ToggleLeft className="w-6 h-6" />}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setEditingSection(section)}
                  data-testid={`edit-section-${section.id}`}
                >
                  <Edit2 className="w-4 h-4" />
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" data-testid={`delete-section-${section.id}`}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete section?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete "{section.title}" from the homepage. Products and their preorder settings will remain unchanged.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={() => deleteSection(section.id)}
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          ))}
        </div>
      )}

      {editingSection && (
        <SectionDialog
          open={!!editingSection}
          onOpenChange={(v) => !v && setEditingSection(null)}
          section={editingSection}
        />
      )}
    </div>
  );
}

function SectionDialog({
  open,
  onOpenChange,
  section,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  section?: Section;
}) {
  const { mutate: create, isPending: isCreating } = useCreateSection();
  const { mutate: update, isPending: isUpdating } = useUpdateSection();
  const { data: products = [] } = useProducts();
  const isPending = isCreating || isUpdating;

  const form = useForm<InsertSection>({
    resolver: zodResolver(insertSectionSchema),
    values: section
      ? {
          title: section.title,
          type: section.type,
          sortOrder: section.sortOrder,
          isActive: section.isActive,
          offerItems: section.offerItems ?? [],
        }
      : {
          title: "",
          type: "products",
          sortOrder: 0,
          isActive: true,
          offerItems: [],
        },
  });

  const onSubmit = (data: InsertSection) => {
    const sectionData = {
      ...data,
      offerItems: data.type === "offer_bulk" ? data.offerItems ?? [] : [],
    };
    if (section) {
      update({ id: section.id, ...sectionData }, { onSuccess: () => onOpenChange(false) });
    } else {
      create(sectionData, { onSuccess: () => onOpenChange(false) });
    }
  };

  const offerItems = form.watch("offerItems") ?? [];
  const updateOfferItems = (nextItems: OfferBulkItem[]) => {
    form.setValue("offerItems", nextItems, { shouldDirty: true, shouldValidate: true });
  };
  const updateOfferItem = (index: number, changes: Partial<OfferBulkItem>) => {
    updateOfferItems(offerItems.map((item, itemIndex) =>
      itemIndex === index ? { ...item, ...changes } : item,
    ));
  };
  const addOfferItem = () => {
    updateOfferItems([
      ...offerItems,
      { productId: "", priceOverride: null, isFree: false, cuttingOptions: [] },
    ]);
  };
  const addOfferCuttingOption = (itemIndex: number) => {
    const item = offerItems[itemIndex];
    if (!item) return;
    const id = `offer-cut-${crypto.randomUUID?.() ?? `${Date.now()}-${item.cuttingOptions.length}`}`;
    updateOfferItem(itemIndex, {
      cuttingOptions: [...item.cuttingOptions, { id, name: "", price: 0 }],
    });
  };
  const updateOfferCuttingOption = (
    itemIndex: number,
    optionIndex: number,
    changes: Partial<OfferBulkItem["cuttingOptions"][number]>,
  ) => {
    const item = offerItems[itemIndex];
    if (!item) return;
    updateOfferItem(itemIndex, {
      cuttingOptions: item.cuttingOptions.map((option, index) =>
        index === optionIndex ? { ...option, ...changes } : option,
      ),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {!section && (
        <DialogTrigger asChild>
          <Button data-testid="button-add-section">
            <Plus className="w-4 h-4 mr-2" /> Add Section
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>{section ? "Edit Section" : "Add New Section"}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input placeholder="e.g. Today's Special" {...field} data-testid="input-section-title" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Type</FormLabel>
                  <Select
                    onValueChange={(value) => {
                      field.onChange(value);
                      if (value === "preorder" && !form.getValues("title").trim()) {
                        form.setValue("title", "Preorder", { shouldDirty: true });
                      }
                    }}
                    value={field.value}
                  >
                    <FormControl>
                      <SelectTrigger data-testid="select-section-type">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="products">Products</SelectItem>
                      <SelectItem value="combos">Combos</SelectItem>
                      <SelectItem value="offer_bulk">Offer|Bulk</SelectItem>
                      <SelectItem value="preorder">Preorder</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            {form.watch("type") === "offer_bulk" && (
              <div className="space-y-3 rounded-xl border bg-muted/30 p-3" data-testid="offer-bulk-editor">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold">Offer|Bulk products</h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Choose products, section-only prices, free items, and optional cutting fees.
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={addOfferItem}>
                    <Plus className="mr-1 h-4 w-4" /> Add product
                  </Button>
                </div>
                {offerItems.length === 0 ? (
                  <p className="rounded-lg bg-background px-3 py-4 text-center text-xs text-muted-foreground">
                    Add at least one product before showing this section.
                  </p>
                ) : (
                  <div className="max-h-[48vh] space-y-3 overflow-y-auto pr-1">
                    {offerItems.map((entry, index) => {
                      const selectedProduct = products.find((product) => product.id === entry.productId);
                      const selectedProductExists = Boolean(selectedProduct);
                      const usedProductIds = new Set(
                        offerItems
                          .filter((_, otherIndex) => otherIndex !== index)
                          .map((item) => item.productId),
                      );
                      return (
                        <div key={`${entry.productId || "new"}-${index}`} className="space-y-3 rounded-lg border bg-background p-3">
                          <div className="flex items-center gap-2">
                            <Select
                              value={entry.productId || undefined}
                              onValueChange={(productId) => updateOfferItem(index, { productId })}
                            >
                              <SelectTrigger aria-label={`Choose product for offer item ${index + 1}`}>
                                <SelectValue placeholder="Choose a product" />
                              </SelectTrigger>
                              <SelectContent>
                                {entry.productId && !selectedProductExists && (
                                  <SelectItem value={entry.productId}>Unavailable product — choose another</SelectItem>
                                )}
                                {products.map((product) => (
                                  <SelectItem
                                    key={product.id}
                                    value={product.id}
                                    disabled={usedProductIds.has(product.id)}
                                  >
                                    {product.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove offer product ${index + 1}`}
                              onClick={() => updateOfferItems(offerItems.filter((_, itemIndex) => itemIndex !== index))}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>

                          {selectedProduct && (
                            <p className="text-xs text-muted-foreground">
                              Normal price: ₹{selectedProduct.price} {selectedProduct.unit ?? ""}
                            </p>
                          )}

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs font-medium">
                              Offer price override
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                value={entry.priceOverride ?? ""}
                                placeholder="Use normal price"
                                disabled={entry.isFree}
                                onChange={(event) => updateOfferItem(index, {
                                  priceOverride: event.target.value === "" ? null : Number(event.target.value),
                                })}
                              />
                            </label>
                            <label className="flex min-h-10 items-center gap-2 pt-4 text-sm font-medium">
                              <input
                                type="checkbox"
                                checked={entry.isFree}
                                onChange={(event) => updateOfferItem(index, {
                                  isFree: event.target.checked,
                                  ...(event.target.checked ? { priceOverride: null } : {}),
                                })}
                              />
                              Free product
                            </label>
                          </div>

                          <div className="space-y-2 border-t pt-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold">Offer cutting choices</span>
                              <Button type="button" variant="outline" size="sm" onClick={() => addOfferCuttingOption(index)}>
                                <Plus className="mr-1 h-3.5 w-3.5" /> Add choice
                              </Button>
                            </div>
                            {entry.cuttingOptions.map((option, optionIndex) => (
                              <div key={option.id} className="grid grid-cols-[1fr_100px_36px] items-end gap-2">
                                <label className="space-y-1 text-xs font-medium">
                                  Choice name
                                  <Input
                                    value={option.name}
                                    onChange={(event) => updateOfferCuttingOption(index, optionIndex, { name: event.target.value })}
                                    placeholder="e.g. Special cut"
                                  />
                                </label>
                                <label className="space-y-1 text-xs font-medium">
                                  Extra fee
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={option.price}
                                    onChange={(event) => updateOfferCuttingOption(index, optionIndex, { price: Number(event.target.value) })}
                                  />
                                </label>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove cutting choice ${optionIndex + 1}`}
                                  onClick={() => updateOfferItem(index, {
                                    cuttingOptions: entry.cuttingOptions.filter((_, currentIndex) => currentIndex !== optionIndex),
                                  })}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {form.formState.errors.offerItems && (
                  <p className="text-xs font-medium text-destructive">
                    Check that each offer product and cutting choice is complete and has a non-negative price.
                  </p>
                )}
              </div>
            )}
            <FormField
              control={form.control}
              name="sortOrder"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sort Order</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      {...field}
                      onChange={(e) => field.onChange(Number(e.target.value))}
                      data-testid="input-section-sortorder"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isPending} data-testid="button-save-section">
              {isPending ? "Saving…" : "Save Section"}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
