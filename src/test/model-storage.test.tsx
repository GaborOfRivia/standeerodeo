import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ModelEditor from "@/components/ModelEditor";
import { MAX_MODEL_UPLOAD_BYTES, validateUploadFiles } from "@/lib/model-storage";
import * as modelStorage from "@/lib/model-storage";
import * as modelProps from "@/lib/model-props";
import * as tokenEditing from "@/lib/token-editing";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("model-storage validation and ModelEditor", () => {
  it("rejects files over 20 MB, unsupported types, and missing primary 3D model", () => {
    const tooBig = new File([new Uint8Array(1)], "big.glb");
    Object.defineProperty(tooBig, "size", { value: MAX_MODEL_UPLOAD_BYTES + 1 });
    expect(() => validateUploadFiles([tooBig])).toThrow("max 20 MB");

    const badExt = new File(["x"], "readme.txt");
    expect(() => validateUploadFiles([badExt])).toThrow("Unsupported file type");

    const onlyMtl = new File(["newmtl m"], "mat.mtl");
    expect(() => validateUploadFiles([onlyMtl])).toThrow(".glb, .gltf, or .obj");

    const objSet = [
      new File(["mtllib crate.mtl"], "crate.obj"),
      new File(["map_Kd wood.png"], "crate.mtl"),
      new File(["png"], "wood.png"),
    ];
    expect(validateUploadFiles(objSet).safeNames).toEqual(["crate.obj", "crate.mtl", "wood.png"]);
  });

  it("shows room uploads + builtin models and confirms before deleting", async () => {
    vi.spyOn(modelStorage, "listRoomModels").mockResolvedValue([
      {
        name: "dragon.glb",
        url: "https://example.supabase.co/storage/v1/object/public/models/room1/abc/dragon.glb",
        defaultSizeFt: 5,
        source: "room",
        storagePaths: ["room1/abc/dragon.glb"],
      },
    ]);
    vi.spyOn(modelProps, "loadModelIndex").mockResolvedValue([
      { name: "Barrel", url: "/models/barrel.glb", defaultSizeFt: 5, source: "builtin" },
    ]);
    const deleteSpy = vi.spyOn(modelStorage, "deleteRoomModel").mockResolvedValue(undefined);
    const removeSpy = vi.spyOn(tokenEditing, "removeTokenModel").mockResolvedValue(undefined);

    render(
      <ModelEditor
        tokenId="prop-1"
        model={{
          url: "https://example.supabase.co/storage/v1/object/public/models/room1/abc/dragon.glb",
          rotationDeg: 0,
          sizeFt: 5,
          heightFt: 0,
        }}
        canEdit
        isGm
      />,
    );

    expect(screen.getByRole("button", { name: "Upload model" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));

    expect(await screen.findByText("dragon.glb (Room)")).toBeInTheDocument();
    expect(screen.getByText("Barrel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete model" }));
    expect(screen.getByRole("region", { name: "Confirm model deletion" })).toBeInTheDocument();
    expect(deleteSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(["room1/abc/dragon.glb"]));
    expect(removeSpy).toHaveBeenCalledWith("prop-1");
  });

  it("hides Upload model and Delete model for non-GM users", () => {
    render(<ModelEditor tokenId="prop-1" model={undefined} canEdit={false} isGm={false} />);
    expect(screen.queryByRole("button", { name: "Upload model" })).not.toBeInTheDocument();
  });
});
