"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

const ConfirmationContext = createContext<
  (question: string) => Promise<boolean>
>(async () => false);

export function useConfirmation() {
  return useContext(ConfirmationContext);
}

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const resolve = useRef<(confirmed: boolean) => void>(null);
  const title = useId();

  useEffect(() => {
    const element = dialog.current;
    if (question && element && !element.open) {
      element.returnValue = "cancel";
      element.showModal();
    }
  }, [question]);

  function confirm(prompt: string) {
    if (resolve.current) return Promise.resolve(false);
    return new Promise<boolean>((complete) => {
      resolve.current = complete;
      setQuestion(prompt);
    });
  }

  return (
    <ConfirmationContext.Provider value={confirm}>
      {children}
      <dialog
        ref={dialog}
        className="confirmation-dialog"
        aria-labelledby={title}
        onClose={(event) => {
          resolve.current?.(event.currentTarget.returnValue === "confirm");
          resolve.current = null;
          setQuestion("");
        }}
      >
        <form method="dialog">
          <h2 id={title}>{question}</h2>
          <div className="confirmation-actions">
            <button value="cancel" autoFocus>
              Go back
            </button>
            <button value="confirm">Confirm action</button>
          </div>
        </form>
      </dialog>
    </ConfirmationContext.Provider>
  );
}
