import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { changeSubscription, disconnectMailAccount, fetchMailDigest, fetchMailMessages, fetchMailStatus, saveMailAi, saveMailCache, type MailAccount, type MailDigest } from "@/lib/mail/mail";

export function useMailStatus(enabled = true) {
  return useQuery({ queryKey: ["mail", "status"], queryFn: fetchMailStatus, enabled });
}

const digestKey = (accounts: MailAccount[]) => ["mail", "digest", accounts.map((a) => a.id).join()];

export function useMailDigest(accounts: MailAccount[] = []) {
  return useQuery({
    queryKey: digestKey(accounts),
    queryFn: () => fetchMailDigest(),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    enabled: accounts.length > 0,
  });
}

export function useMailMessages(accounts: MailAccount[] = []) {
  return useQuery({
    queryKey: ["mail", "messages", accounts.map((a) => a.id).join()],
    queryFn: fetchMailMessages,
    staleTime: 5 * 60_000,
    enabled: accounts.length > 0,
  });
}

export function useRefreshMailDigest(accounts: MailAccount[] = []) {
  const queryClient = useQueryClient();
  return useMutation<MailDigest, Error>({
    mutationFn: () => fetchMailDigest(true),
    onSuccess: (digest) => {
      queryClient.setQueryData(digestKey(accounts), digest);
      void queryClient.invalidateQueries({ queryKey: ["mail", "messages"] });
    },
  });
}

export function useSaveMailAi() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveMailAi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["mail"] }),
  });
}

export function useSaveMailCache() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveMailCache,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["mail"] }),
  });
}

export function useDisconnectMail() {
  const queryClient = useQueryClient();
  return useMutation<{ ok: true }, Error, string>({
    mutationFn: disconnectMailAccount,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["mail"] }),
  });
}

export function useChangeSubscription(accounts: MailAccount[] = []) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: changeSubscription,
    onSuccess: ({ subscriptions }) => queryClient.setQueryData<MailDigest>(digestKey(accounts), (digest) => digest && { ...digest, subscriptions }),
  });
}
