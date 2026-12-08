const fs = require('fs').promises;
const path = require('path');

class FaceRecognitionService {
  constructor() {
    this.tempDir = path.join(__dirname, '..', '..', 'temp');
    this.ensureTempDir();
  }

  async ensureTempDir() {
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch (error) {
      console.error('Failed to create temp directory:', error.message);
    }
  }

  parseDescriptor(raw) {
    if (!raw) return null;
    let data = raw;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (_) {
        return null;
      }
    }
    if (data && typeof data === 'object') {
      if (Array.isArray(data)) {
        return data.map(Number);
      }
      return Object.values(data).map(Number);
    }
    return null;
  }

  async registerFace(userId, descriptorData) {
    try {
      if (!descriptorData) {
        throw new Error('Face descriptor tidak diberikan');
      }

      const parsed = this.parseDescriptor(descriptorData);
      if (parsed && parsed.length === 128) {
        return {
          faceId: userId,
          descriptor: parsed,
          registeredAt: new Date().toISOString()
        };
      }

      throw new Error(`Format descriptor tidak valid (dimensi: ${parsed ? parsed.length : 0}, diharapkan: 128)`);
    } catch (error) {
      throw new Error(`Face registration failed: ${error.message}`);
    }
  }

  findBestMatch(inputDescriptor, candidates, threshold = 0.55) {
    const inputDesc = this.parseDescriptor(inputDescriptor);
    if (!inputDesc || inputDesc.length !== 128) {
      return { success: false, reason: 'Descriptor input tidak valid (harus 128 dimensi)' };
    }

    let bestMatch = null;
    let minDistance = Infinity;

    for (const candidate of candidates) {
      const candidateDesc = this.parseDescriptor(candidate.descriptor);
      if (!candidateDesc || candidateDesc.length !== 128) continue;

      const distance = this.euclideanDistance(inputDesc, candidateDesc);
      if (distance < minDistance) {
        minDistance = distance;
        bestMatch = {
          user: candidate.user,
          distance: Number(distance.toFixed(4)),
          confidence: Number(((1 - Math.min(distance, 1.0)) * 100).toFixed(1))
        };
      }
    }

    if (bestMatch && minDistance <= threshold) {
      return {
        success: true,
        match: bestMatch
      };
    }

    return {
      success: false,
      minDistance: minDistance !== Infinity ? Number(minDistance.toFixed(4)) : null,
      reason: 'Wajah tidak cocok dengan data pengguna manapun'
    };
  }

  async verifyFace(userId, inputDescriptor, savedDescriptor, threshold = 0.55) {
    try {
      const inputDesc = this.parseDescriptor(inputDescriptor);
      const savedDesc = this.parseDescriptor(savedDescriptor);

      if (!inputDesc || !savedDesc) {
        return { success: false, reason: 'Descriptor tidak lengkap' };
      }

      if (inputDesc.length !== savedDesc.length) {
        return { success: false, reason: 'Dimensi descriptor tidak cocok' };
      }

      const distance = this.euclideanDistance(inputDesc, savedDesc);
      const isSamePerson = distance <= threshold;
      const similarity = ((1 - Math.min(distance, 1.0)) * 100).toFixed(1);

      return {
        success: isSamePerson,
        confidence: Number(similarity),
        distance: Number(distance.toFixed(4)),
        match: isSamePerson
      };
    } catch (error) {
      return { success: false, reason: error.message };
    }
  }

  euclideanDistance(desc1, desc2) {
    let sum = 0;
    for (let i = 0; i < desc1.length; i++) {
      const diff = desc1[i] - desc2[i];
      sum += diff * diff;
    }
    return Math.sqrt(sum);
  }

  async cleanup() {
    try {
      await fs.rm(this.tempDir, { recursive: true, force: true });
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch (error) {
      console.error('Cleanup failed:', error.message);
    }
  }
}

module.exports = new FaceRecognitionService();


