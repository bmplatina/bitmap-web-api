import multer, { FileFilterCallback } from "multer";
import { Request } from "express";
import path from "path";
import fs from "fs";
import semver from "semver";

// 1. 폴더 생성 로직 (동기식 처리)
try {
  fs.readdirSync("uploads");
} catch (error) {
  console.error("uploads 폴더가 없어 생성합니다.");
  fs.mkdirSync("uploads");
}

// 2. 스토리지 설정 (타입 명시)
const storage = multer.diskStorage({
  destination: (
    req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, destination: string) => void,
  ) => {
    let uploadPath = "uploads/";

    // 게임 이미지: req.body.gameBinaryName을 사용하여 경로 설정
    if (req.body) {
      if (req.body.gameBinaryName) {
        uploadPath = path.join("uploads", "game", req.body.gameBinaryName);
      } else if (req.body.email) {
        uploadPath = path.join(
          "uploads",
          "avatar",
          (req.body.email as string).split("@")[0],
          (req.body.email as string).split("@")[1],
        );
      }
    }

    // 폴더가 없는 경우 생성 (recursive: true로 상위 폴더까지 생성)
    if (!fs.existsSync(uploadPath)) {
      try {
        fs.mkdirSync(uploadPath, { recursive: true });
      } catch (error) {
        console.error("폴더 생성 실패:", error);
      }
    }

    cb(null, uploadPath);
  },
  filename: (
    req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, filename: string) => void,
  ) => {
    const ext = path.extname(file.originalname);
    const basename = path.basename(file.originalname, ext);
    cb(null, `${basename}_${Date.now()}${ext}`);
  },
});

// 3. 파일 필터링 (선택 사항)
const fileFilterImage = (
  req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
) => {
  // 허용할 확장자 정규식
  const allowedTypes = /jpeg|jpg|png/;
  // 파일 확장자 확인
  const extname = allowedTypes.test(
    path.extname(file.originalname).toLowerCase(),
  );
  // MIME 타입 확인 (이중 보안)
  const mimetype = allowedTypes.test(file.mimetype);

  if (extname && mimetype) {
    return cb(null, true);
  } else {
    // 거부 시 에러 메시지 전달
    return cb(
      new Error(
        "지원되지 않는 파일 형식입니다. (png, jpg, jpeg만 가능)",
      ) as any,
      false,
    );
  }
};

const fileFilterDesync = (
  req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback,
) => {
  // 허용할 확장자 정규식
  const allowedTypes = /^\.(catar|caibx|caidx)$/;
  // 파일 확장자 확인
  // desync 파일은 표준 MIME 타입이 없어 브라우저가 application/octet-stream 으로 전송하므로
  // MIME 타입 검사는 하지 않고 확장자만 확인함
  const extname = allowedTypes.test(
    path.extname(file.originalname).toLowerCase(),
  );

  if (extname) {
    // 필드 검증 및 중복 확인을 디스크에 쓰기 전에 수행 (거부된 업로드가 파일을 남기지 않도록)
    const target = resolveDesyncTarget(req, file);
    if (target instanceof Error) return cb(target as any, false);

    if (fs.existsSync(path.join(target.directory, target.fileName))) {
      return cb(new Error("already-exists") as any, false);
    }
    return cb(null, true);
  } else {
    // 거부 시 에러 메시지 전달
    return cb(
      new Error(
        "지원되지 않는 파일 형식입니다. (catar, caibx, caidx만 가능)",
      ) as any,
      false,
    );
  }
};

// 3-1. Desync(caidx/catar/caibx) 전용 저장 경로 계산
// uploads/game/caidx/{gameId}/{platform}_v{version}.{ext}
// multipart 에서 텍스트 필드(gameId, platform, version)가 파일보다 먼저 append 되어야 req.body 로 읽을 수 있음
const DESYNC_PLATFORMS = ["Windows", "macOS"] as const;

type DesyncTarget = { directory: string; fileName: string };

function resolveDesyncTarget(
  req: Request,
  file: Express.Multer.File,
): DesyncTarget | Error {
  const { gameId, platform, version } = req.body ?? {};

  // gameId 는 경로에 들어가므로 양의 정수만 허용 (경로 조작 방지)
  if (typeof gameId !== "string" || !/^[1-9]\d*$/.test(gameId)) {
    return new Error("invalid-gameId");
  }
  if (!DESYNC_PLATFORMS.includes(platform)) {
    return new Error("invalid-platform");
  }
  if (typeof version !== "string" || !version) {
    return new Error("invalid-version");
  }
  const cleanVersion = semver.valid(version);
  if (!cleanVersion) {
    return new Error("invalid-semver-format");
  }

  const ext = path.extname(file.originalname).toLowerCase();

  return {
    directory: path.join("uploads", "game", "caidx", gameId),
    fileName: `${platform}_v${cleanVersion}${ext}`,
  };
}

const desyncStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const target = resolveDesyncTarget(req, file);
    if (target instanceof Error) return cb(target, "");

    try {
      fs.mkdirSync(target.directory, { recursive: true });
    } catch (error: any) {
      return cb(error, "");
    }
    cb(null, target.directory);
  },
  filename: (req, file, cb) => {
    const target = resolveDesyncTarget(req, file);
    if (target instanceof Error) return cb(target, "");
    cb(null, target.fileName);
  },
});

// 4. Multer 인스턴스 생성 및 export
const uploadGameImage = multer({
  storage: storage,
  fileFilter: fileFilterImage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB 제한
});

const uploadDesyncFile = multer({
  storage: desyncStorage,
  fileFilter: fileFilterDesync,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB 제한
});

export { uploadGameImage, uploadDesyncFile };
