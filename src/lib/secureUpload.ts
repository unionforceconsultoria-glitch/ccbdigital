import { supabase } from "@/integrations/supabase/client";
import { callSecureApi } from "@/lib/secureApi";

export async function uploadProtectedFile(
  file: File | Blob,
  folder: "envios" | "admin" | "originais" | "relatorios" | "assinaturas",
  filename: string,
  inventarioId?: string,
): Promise<string> {
  const grant = await callSecureApi<{ path: string; token: string }>("storage-upload-grant", {
    folder,
    filename,
    inventarioId,
  }, inventarioId);
  const { error } = await supabase.storage.from("documentos").uploadToSignedUrl(grant.path, grant.token, file, {
    contentType: file.type || "application/octet-stream",
    cacheControl: "3600",
  });
  if (error) throw new Error("Não foi possível enviar o arquivo. Tente novamente.");
  return supabase.storage.from("documentos").getPublicUrl(grant.path).data.publicUrl;
}