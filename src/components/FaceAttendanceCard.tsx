import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useEnrollFace, useFaceEnrollment, useFacePunch } from '@/hooks/useFaceAttendance';
import { requestCameraPermission, requestLocationPermission } from '@/lib/native';
import { toast } from 'sonner';
import { Camera, ScanFace, LogIn, LogOut, ShieldCheck } from 'lucide-react';

export default function FaceAttendanceCard({
  hasMarkedPresent,
  hasExited,
}: {
  hasMarkedPresent: boolean;
  hasExited: boolean;
}) {
  const { data: enrollment, isLoading } = useFaceEnrollment();
  const enrollFace = useEnrollFace();
  const facePunch = useFacePunch();
  const enrolled = !!enrollment?.id;
  const [permBusy, setPermBusy] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  // Punch in again after punch-out (same day re-entry)
  const canPunchIn = enrolled && (!hasMarkedPresent || hasExited);
  const canPunchOut = enrolled && hasMarkedPresent && !hasExited;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cam = await requestCameraPermission();
      if (!cancelled && cam.ok) setCameraReady(true);
      await requestLocationPermission();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const enablePermissions = async () => {
    setPermBusy(true);
    try {
      const cam = await requestCameraPermission();
      if (cam.ok) {
        setCameraReady(true);
        toast.success('Camera ready');
      } else {
        setCameraReady(false);
        toast.error(cam.message || 'Camera not available');
      }
      const locOk = await requestLocationPermission();
      if (locOk) toast.success('Location ready');
      else toast.message('Location not granted yet — allow it when the browser asks.');
    } finally {
      setPermBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <ScanFace className="w-4 h-4" /> Face Attendance
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Allow camera when asked. On iPhone, live camera needs HTTPS or localhost; otherwise the photo picker opens.
          Location is saved on punch and while you are working.
        </p>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full sm:w-auto"
          disabled={permBusy}
          onClick={enablePermissions}
        >
          <ShieldCheck className="w-4 h-4 mr-2" />
          {cameraReady ? 'Permissions enabled' : 'Allow camera & location'}
        </Button>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Checking enrollment…</p>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              type="button"
              variant={enrolled ? 'secondary' : 'default'}
              className="w-full sm:w-auto"
              disabled={enrollFace.isPending}
              onClick={() =>
                enrollFace.mutate(undefined, {
                  onSuccess: () => toast.success(enrolled ? 'Face re-enrolled' : 'Face enrolled'),
                  onError: (err: any) => toast.error(err.message || 'Enrollment failed'),
                })
              }
            >
              <Camera className="w-4 h-4 mr-2" />
              {enrolled ? 'Re-enroll Face' : 'Enroll Face'}
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={!canPunchIn || facePunch.isPending}
              onClick={() =>
                facePunch.mutate(
                  { mode: 'entry' },
                  {
                    onSuccess: () => toast.success('Punched in with face'),
                    onError: (err: any) => toast.error(err.message || 'Punch in failed'),
                  }
                )
              }
            >
              <LogIn className="w-4 h-4 mr-2" /> Punch In
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={!canPunchOut || facePunch.isPending}
              onClick={() =>
                facePunch.mutate(
                  { mode: 'exit' },
                  {
                    onSuccess: () => toast.success('Punched out with face'),
                    onError: (err: any) => toast.error(err.message || 'Punch out failed'),
                  }
                )
              }
            >
              <LogOut className="w-4 h-4 mr-2" /> Punch Out
            </Button>
          </div>
        )}
        {!enrolled && !isLoading && (
          <p className="text-xs text-amber-700 dark:text-amber-400">Enroll your face before using face punch.</p>
        )}
        {hasMarkedPresent && hasExited && (
          <p className="text-xs text-muted-foreground">You punched out — Punch In is available again for re-entry.</p>
        )}
      </CardContent>
    </Card>
  );
}
