import { MessageCircle, Phone } from "lucide-react";

const WHATSAPP_URL = `https://wa.me/919619590694?text=${encodeURIComponent(
  "Hi Fresh Stock Xchange, I need help with an order.",
)}`;

export function WhatsAppFloatingButton() {
  return (
    <a
      href={WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with Fresh Stock Xchange on WhatsApp"
      title="Chat with us on WhatsApp"
      data-testid="floating-whatsapp-button"
      className="fixed bottom-3 right-3 z-[45] flex h-12 w-12 items-center justify-center rounded-full bg-[#1B324D] p-0 shadow-md transition duration-200 hover:-translate-y-1 hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1B324D]/25 sm:bottom-4 sm:right-4"
    >
      <span className="relative flex items-center justify-center" aria-hidden="true">
        <MessageCircle className="h-7 w-7 text-white" strokeWidth={2} />
        <Phone className="absolute h-3 w-3 text-white" strokeWidth={2.75} />
      </span>
    </a>
  );
}
