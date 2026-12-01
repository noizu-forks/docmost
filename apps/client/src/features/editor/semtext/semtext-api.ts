/** REST client for the SemText source API (phase 1a controller). */
import api from "@/lib/api-client";

export interface ISemtextSourceResponse {
  id: string;
  slugId: string;
  title: string;
  contentFormat: string;
  source: string;
  updatedAt: string;
  permissions?: { canEdit: boolean; hasRestriction: boolean };
}

export async function getSemtextSource(
  pageId: string,
): Promise<ISemtextSourceResponse> {
  const res = await api.get<ISemtextSourceResponse>(`/pages/${pageId}/source`);
  return res.data;
}

export async function putSemtextSource(
  pageId: string,
  source: string,
): Promise<ISemtextSourceResponse> {
  const res = await api.put<ISemtextSourceResponse>(`/pages/${pageId}/source`, {
    source,
  });
  return res.data;
}
