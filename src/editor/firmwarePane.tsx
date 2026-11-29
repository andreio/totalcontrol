import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMidiCommsContext } from "@/hooks/useMidiComms";
import React, { ChangeEvent } from "react";

export const FirmwarePane = () => {
  const { updateDisplayFirmware } = useMidiCommsContext();
  const [file, setFile] = React.useState<File>();
  const setFileCallback = React.useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0]),
    []
  );
  const updateDisplayCallbackFirmware = React.useCallback(() => {
    if (!file) {
      return;
    }
    updateDisplayFirmware(file);
  }, [file, updateDisplayFirmware]);
  return (
    <Card className="w-full p-3">
      <CardHeader>
        <CardTitle>Display firmware</CardTitle>
        <CardDescription>Update display firmware</CardDescription>
      </CardHeader>
      <CardContent>
        <Label htmlFor="display-tft">Firmware file(.tft)</Label>
        <Input
          id="display-tft"
          type="file"
          accept=".tft"
          onChange={setFileCallback}
        />
      </CardContent>
      <CardFooter>
        <Button
          disabled={!file}
          variant="destructive"
          onClick={updateDisplayCallbackFirmware}
        >
          Update
        </Button>
      </CardFooter>
    </Card>
  );
};
