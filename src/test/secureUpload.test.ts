import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ grant: vi.fn(), upload: vi.fn(), url: vi.fn() }));
vi.mock("@/lib/secureApi", () => ({ callSecureApi: mocks.grant }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ uploadToSignedUrl: mocks.upload, getPublicUrl: mocks.url }) } },
}));
import { uploadProtectedFile } from "@/lib/secureUpload";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.grant.mockResolvedValue({ path: "envios/server-generated.pdf", token: "signed-grant" });
  mocks.upload.mockResolvedValue({ error: null });
  mocks.url.mockReturnValue({ data: { publicUrl: "https://example.test/document.pdf" } });
});

it("uploads public submissions only to the server-authorized path", async () => {
  const file = new Blob(["pdf"], { type: "application/pdf" });
  await expect(uploadProtectedFile(file, "envios", "form.pdf")).resolves.toBe("https://example.test/document.pdf");
  expect(mocks.upload).toHaveBeenCalledWith("envios/server-generated.pdf", "signed-grant", file, {
    contentType: "application/pdf", cacheControl: "3600",
  });
});

it("requests a grant using the specific inventory access key", async () => {
  await uploadProtectedFile(new Blob(["pdf"]), "originais", "report.pdf", "inventory-a");
  expect(mocks.grant).toHaveBeenCalledWith("storage-upload-grant", {
    folder: "originais", filename: "report.pdf", inventarioId: "inventory-a",
  }, "inventory-a");
});

it("does not upload when the server denies access", async () => {
  mocks.grant.mockRejectedValue(new Error("Access denied"));
  await expect(uploadProtectedFile(new Blob(["pdf"]), "admin", "form.pdf")).rejects.toThrow("Access denied");
  expect(mocks.upload).not.toHaveBeenCalled();
});