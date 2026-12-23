import { useEffect, useRef, useState } from "react";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { toIsbn13 } from "../shared/isbn";
import { ErrorNote } from "./ui";

prepareZXingModule({
  overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) },
});

async function findIsbn(image: ImageData | Blob): Promise<{ isbn: string | null; sawOther: boolean }> {
  const codes = await readBarcodes(image, { formats: ["EAN13"], tryHarder: true, maxNumberOfSymbols: 4 });
  const isbn = codes.map((c) => toIsbn13(c.text)).find(Boolean) ?? null;
  return { isbn, sawOther: !isbn && codes.length > 0 };
}

const NOT_A_BOOK = "That barcode isn't a book ISBN. Look for one starting with 978 or 979.";

export default function Scanner({ onFound }: { onFound: (isbn: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onFound);
  found.current = onFound;
  const [problem, setProblem] = useState("");
  const [hint, setHint] = useState("Point at the barcode on the back cover");

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    async function tick() {
      const v = video.current;
      if (stopped || !v) return;
      if (v.videoWidth) {
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        ctx.drawImage(v, 0, 0);
        const { isbn, sawOther } = await findIsbn(ctx.getImageData(0, 0, canvas.width, canvas.height))
          .catch(() => ({ isbn: null, sawOther: false }));
        if (stopped) return;
        if (isbn) { stopped = true; found.current(isbn); return; }
        if (sawOther) setHint(NOT_A_BOOK);
      }
      timer = window.setTimeout(tick, 120);
    }

    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error("no camera");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream;
        await video.current.play();
        tick();
      } catch (e) {
        if (stopped) return;
        const denied = e instanceof DOMException && e.name === "NotAllowedError";
        setProblem(denied
          ? "Camera access is off. Allow it for this site in your phone's settings, or take a photo below."
          : "The camera didn't start. You can take a photo of the barcode below.");
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function fromPhoto(file: File | undefined) {
    if (!file) return;
    setHint("Reading the photo...");
    const { isbn, sawOther } = await findIsbn(file).catch(() => ({ isbn: null, sawOther: false }));
    if (isbn) onFound(isbn);
    else {
      const text = sawOther ? NOT_A_BOOK : "No barcode found in that photo. Try again, closer and in good light.";
      setHint(text);
      if (problem) setProblem(text);
    }
  }

  return (
    <div className="scanner">
      {problem ? <ErrorNote>{problem}</ErrorNote> : (
        <div className="viewfinder">
          <video ref={video} playsInline muted />
          <div className="aim" aria-hidden="true" />
          <p role="status">{hint}</p>
        </div>
      )}
      <label className="button quiet">
        Take a photo of the barcode
        <input type="file" accept="image/*" capture="environment" className="visually-hidden"
          onChange={(e) => { fromPhoto(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
    </div>
  );
}
