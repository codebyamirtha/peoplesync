import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) cb(null, true);
    else cb(ApiError.badRequest('Only JPG, PNG or WEBP images are allowed'));
  },
}).single('photo');
