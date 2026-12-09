import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

export const UPGRADE_EMAIL_NOTICE = "프리미엄 업그레이드가 완료되면 신청한 이메일로 안내 메일을 보내드립니다. 받은편지함과 스팸함을 확인해 주세요.";

interface ConfirmationOptions {
  actionLabel?: string;
  cancelLabel?: string;
  completionNotice?: string;
}

interface ConfirmationRequest extends ConfirmationOptions {
  emails: string[];
  resolve: (confirmed: boolean) => void;
}

function RegistrationEmailDialog({
  emails, actionLabel = "확인하고 등록하기", cancelLabel = "이메일 수정",
  completionNotice = UPGRADE_EMAIL_NOTICE, onDecision,
}: ConfirmationOptions & {
  emails: string[];
  onDecision: (confirmed: boolean) => void;
}) {
  const [checked, setChecked] = useState(false);
  const hasExternalAddress = emails.some((email) => !/@(gmail|googlemail)\.com$/i.test(email));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onDecision(false); }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Google 로그인 계정 확인</DialogTitle>
          <DialogDescription>
            아래 주소가 평소 <a href="https://snorkl.app" target="_blank" rel="noopener noreferrer">Snorkl</a>에서
            {' '}Google로 로그인할 때 사용하는 이메일인지 확인해 주세요.
          </DialogDescription>
        </DialogHeader>
        <ul aria-label="신청 이메일" className="max-h-32 overflow-y-auto rounded-lg bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900">
          {emails.map((email) => <li className="break-all" key={email}>{email}</li>)}
        </ul>
        {hasExternalAddress && (
          <p className="text-sm text-slate-700">
            네이버(naver.com), 한메일(hanmail.net), 학교 메일 등을 입력하셨다면 해당 주소로 Google 로그인을 먼저 시도해 보세요. 다른 주소로 로그인된다면 신청 이메일을 수정해 주세요.
          </p>
        )}
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm font-medium">
          <input type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-blue-600" />
          {emails.length === 1
            ? "이 이메일로 Snorkl에 Google 로그인이 가능한 것을 확인했습니다."
            : "목록의 모든 이메일로 Snorkl에 Google 로그인이 가능한 것을 확인했습니다."}
        </label>
        {completionNotice && <p className="text-sm text-slate-600">{completionNotice}</p>}
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>{cancelLabel}</DialogClose>
          <Button type="button" disabled={!checked} onClick={() => onDecision(true)}>{actionLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function useRegistrationEmailConfirmation() {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null);

  const confirmEmails = useCallback((emails: string[], options: ConfirmationOptions = {}) => {
    return new Promise<boolean>((resolve) => {
      setRequest({ ...options, emails: [...new Set(emails.map((email) => email.trim().toLowerCase()))], resolve });
    });
  }, []);

  function finish(confirmed: boolean) {
    request?.resolve(confirmed);
    setRequest(null);
  }

  return {
    confirmEmails,
    confirmationDialog: request && <RegistrationEmailDialog {...request} onDecision={finish} />,
  };
}
